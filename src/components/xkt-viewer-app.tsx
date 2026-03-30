"use client";

import type {
  ProjectDetail,
  ProjectFacetsResponse,
  ProjectObjectListItem,
  ProjectObjectsResponse,
  ProjectSummary,
} from "@/lib/projects/contracts";
import type {
  LoadXKTModel,
  LoadedXKTModel,
  XKTLoaderPlugin,
} from "@xeokit/xeokit-sdk/src/plugins/XKTLoaderPlugin/XKTLoaderPlugin.js";
import type {
  MetaObjectNode,
  Viewer,
} from "@xeokit/xeokit-sdk/src/viewer/Viewer.js";
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from "react";

type ViewerInstance = Viewer;
type LoaderInstance = XKTLoaderPlugin;
type LoadedModelInstance = LoadedXKTModel;

const DEMO_MANIFEST_URL =
  "https://xeokit.github.io/xeokit-sdk/assets/models/xkt/v10/split/Karhumaki-Bridge/model.xkt.manifest.json";

type SourceDescriptor = {
  label: string;
  detail: string;
};

type ApiError = {
  error?: string;
};

type ViewMode = "overview" | "per-file";

type ProjectFilterState = {
  searchQuery: string;
  selectedStorey: string;
  selectedType: string;
  propertyKey: string;
  propertyValue: string;
};

type SceneEntry = {
  key: string;
  modelId: string;
  label: string;
  model: LoadedModelInstance;
  objectIds: string[];
  metaObjectIds: string[];
  projectFileId: string | null;
  fileName: string | null;
};

const EMPTY_FACETS: ProjectFacetsResponse = {
  totalObjects: 0,
  storeys: [],
  types: [],
};

function createEmptyFilterState(): ProjectFilterState {
  return {
    searchQuery: "",
    selectedStorey: "",
    selectedType: "",
    propertyKey: "",
    propertyValue: "",
  };
}

function formatBytes(size: number) {
  if (size < 1024) {
    return `${size} o`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} Ko`;
  }

  return `${(size / (1024 * 1024)).toFixed(2)} Mo`;
}

function sortFilesByName(files: File[]) {
  return [...files].sort((left, right) =>
    left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

function inferProjectName(files: File[], explicitName: string) {
  const trimmedName = explicitName.trim();

  if (trimmedName) {
    return trimmedName;
  }

  if (files.length === 1) {
    return files[0].name.replace(/\.xkt$/i, "");
  }

  return `${files[0]?.name.replace(/\.xkt$/i, "") ?? "Projet"} +${Math.max(
    files.length - 1,
    0,
  )}`;
}

function describeProject(
  project: Pick<ProjectSummary, "fileCount" | "totalSize" | "objectCount">,
) {
  return `${project.fileCount} fichiers · ${formatBytes(project.totalSize)} · ${project.objectCount} objets indexés`;
}

function statusPillClass(status: ProjectSummary["latestImportStatus"]) {
  switch (status) {
    case "READY":
      return "border-emerald-300/80 bg-emerald-50 text-emerald-700";
    case "INDEXING":
      return "border-amber-300/80 bg-amber-50 text-amber-700";
    case "FAILED":
      return "border-rose-300/80 bg-rose-50 text-rose-700";
    default:
      return "border-slate-300/80 bg-slate-50 text-slate-700";
  }
}

function findStorey(metaObject: MetaObjectNode | null | undefined) {
  let current: MetaObjectNode | null | undefined = metaObject;

  while (current) {
    if (current.type === "IfcBuildingStorey") {
      return current;
    }

    current = current.parent ?? null;
  }

  return null;
}

function extractIndexedObjects(
  metaObjects: Record<string, MetaObjectNode | undefined>,
  metaObjectIds: string[],
  projectFileId: string,
) {
  return metaObjectIds
    .map((metaObjectId) => metaObjects[metaObjectId])
    .filter((metaObject): metaObject is MetaObjectNode => Boolean(metaObject))
    .map((metaObject) => {
      const storey = findStorey(metaObject);
      const properties = {
        ...(metaObject.attributes ?? {}),
        ...(metaObject.external !== undefined
          ? { external: metaObject.external }
          : {}),
      };

      return {
        projectFileId,
        objectId: String(metaObject.id),
        parentObjectId: metaObject.parent ? String(metaObject.parent.id) : null,
        originalSystemId: metaObject.originalSystemId ?? null,
        name: metaObject.name ?? null,
        type: metaObject.type ?? null,
        storeyObjectId: storey ? String(storey.id) : null,
        storeyName: storey?.name ?? null,
        properties,
      };
    });
}

async function parseJsonResponse<T>(response: Response) {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function fetchJSONResource(resource: string | number) {
  const response = await fetch(String(resource));

  if (!response.ok) {
    throw new Error(`Impossible de charger ${resource}.`);
  }

  return response.json();
}

async function fetchArrayBufferResource(resource: string | number) {
  const response = await fetch(String(resource));

  if (!response.ok) {
    throw new Error(`Impossible de charger ${resource}.`);
  }

  return response.arrayBuffer();
}

function countVisibleFiles(fileVisibility: Record<string, boolean>) {
  return Object.values(fileVisibility).filter(Boolean).length;
}

void countVisibleFiles;

export function XKTViewerShell() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-slate-900/90 px-4 backdrop-blur">
        <div className="h-9 w-9 rounded-xl bg-white/10" />
        <span className="font-semibold text-white">Dalika XKT</span>
        <div className="flex-1" />
        <div className="h-8 w-24 rounded-full bg-white/8" />
        <div className="h-8 w-28 rounded-full bg-white/8" />
      </header>
      <div className="flex flex-1 overflow-hidden">
        <aside className="flex w-72 shrink-0 flex-col border-r border-white/8 bg-slate-900">
          <div className="flex shrink-0 gap-1 border-b border-white/8 px-2 pt-2">
            {["Charger", "Projets", "Explorer"].map((label) => (
              <div key={label} className="h-9 flex-1 rounded-t-xl bg-white/6" />
            ))}
          </div>
          <div className="space-y-3 p-4">
            <div className="h-10 rounded-xl bg-white/8" />
            <div className="h-10 rounded-xl bg-white/12" />
            <div className="h-10 rounded-xl bg-white/6" />
          </div>
        </aside>
        <div className="relative flex-1 bg-slate-950">
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-md rounded-[1.6rem] border border-white/12 bg-slate-950/72 p-6 text-center text-white shadow-[0_0_80px_var(--viewer-glow)] backdrop-blur">
              <p className="font-mono text-[0.72rem] uppercase tracking-[0.26em] text-white/55">
                Loading
              </p>
              <h3 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">
                Préparation du viewer
              </h3>
              <p className="mt-3 text-sm leading-7 text-white/70">
                Le rendu interactif démarre côté client. Les projets persistés
                pourront ensuite être explorés en vue d&apos;ensemble ou fichier
                par fichier.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function XKTViewerApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewerRef = useRef<ViewerInstance | null>(null);
  const loaderRef = useRef<LoaderInstance | null>(null);
  const sceneEntriesRef = useRef<Map<string, SceneEntry>>(new Map());

  const [viewerReady, setViewerReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState("Initialisation du viewer...");
  const [error, setError] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [sourceDescriptor, setSourceDescriptor] =
    useState<SourceDescriptor | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(
    null,
  );
  const [isPersistingProject, setIsPersistingProject] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("overview");
  const [activeProjectFileId, setActiveProjectFileId] = useState<string | null>(
    null,
  );
  const [fileVisibility, setFileVisibility] = useState<Record<string, boolean>>(
    {},
  );
  const [overviewFilters, setOverviewFilters] = useState<ProjectFilterState>(
    createEmptyFilterState(),
  );
  const [fileFiltersById, setFileFiltersById] = useState<
    Record<string, ProjectFilterState>
  >({});
  const [facets, setFacets] = useState<ProjectFacetsResponse>(EMPTY_FACETS);
  const [facetsLoading, setFacetsLoading] = useState(false);
  const [filtersLoading, setFiltersLoading] = useState(false);
  const [objectResults, setObjectResults] =
    useState<ProjectObjectsResponse | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<
    "charger" | "projets" | "explorer"
  >("charger");

  const currentFilterState =
    viewMode === "per-file" && activeProjectFileId
      ? (fileFiltersById[activeProjectFileId] ?? createEmptyFilterState())
      : overviewFilters;

  const deferredSearchQuery = useDeferredValue(currentFilterState.searchQuery);
  const deferredPropertyValue = useDeferredValue(
    currentFilterState.propertyValue,
  );
  const hasActiveProjectFilters = Boolean(
    deferredSearchQuery.trim() ||
    currentFilterState.selectedStorey ||
    currentFilterState.selectedType ||
    currentFilterState.propertyKey.trim() ||
    deferredPropertyValue.trim(),
  );

  const fetchProjects = useCallback(
    async (preferredProjectId?: string) => {
      setProjectsLoading(true);
      setProjectsError(null);

      try {
        const response = await fetch("/api/projects", { cache: "no-store" });
        const payload = await parseJsonResponse<
          { projects: ProjectSummary[] } & ApiError
        >(response);

        if (!response.ok) {
          throw new Error(
            payload?.error ?? "Impossible de récupérer les projets indexés.",
          );
        }

        const fetchedProjects = payload?.projects ?? [];
        setProjects(fetchedProjects);

        if (preferredProjectId) {
          startTransition(() => setSelectedProjectId(preferredProjectId));
        } else if (!selectedProjectId && fetchedProjects.length > 0) {
          startTransition(() => setSelectedProjectId(fetchedProjects[0].id));
        }
      } catch (caughtError) {
        setProjectsError(
          caughtError instanceof Error
            ? caughtError.message
            : "Impossible de récupérer les projets indexés.",
        );
      } finally {
        setProjectsLoading(false);
      }
    },
    [selectedProjectId],
  );

  function resetProjectFilters() {
    setOverviewFilters(createEmptyFilterState());
    setFileFiltersById({});
    setObjectResults(null);
    setFacets(EMPTY_FACETS);
  }

  function resetProjectContext() {
    setActiveProject(null);
    setActiveProjectId(null);
    setViewMode("overview");
    setActiveProjectFileId(null);
    setFileVisibility({});
    setFacetsLoading(false);
    setFiltersLoading(false);
    resetProjectFilters();
  }

  function updateCurrentFilters(
    updater: (previous: ProjectFilterState) => ProjectFilterState,
  ) {
    if (viewMode === "per-file" && activeProjectFileId) {
      setFileFiltersById((previous) => ({
        ...previous,
        [activeProjectFileId]: updater(
          previous[activeProjectFileId] ?? createEmptyFilterState(),
        ),
      }));
      return;
    }

    setOverviewFilters((previous) => updater(previous));
  }

  function clearCurrentProjectFilters() {
    updateCurrentFilters(() => createEmptyFilterState());
  }

  async function fetchProjectDetail(projectId: string) {
    const response = await fetch(`/api/projects/${projectId}`, {
      cache: "no-store",
    });
    const payload = await parseJsonResponse<
      { project: ProjectDetail } & ApiError
    >(response);

    if (!response.ok || !payload?.project) {
      throw new Error(payload?.error ?? "Impossible de charger ce projet.");
    }

    return payload.project;
  }

  async function fetchProjectFacets(projectId: string, projectFileId?: string) {
    const params = new URLSearchParams();

    if (projectFileId) {
      params.set("fileId", projectFileId);
    }

    const suffix = params.toString() ? `?${params.toString()}` : "";
    const response = await fetch(`/api/projects/${projectId}/facets${suffix}`, {
      cache: "no-store",
    });
    const payload = await parseJsonResponse<ProjectFacetsResponse & ApiError>(
      response,
    );

    if (!response.ok || !payload) {
      throw new Error(
        payload?.error ?? "Impossible de récupérer les facettes du projet.",
      );
    }

    return {
      totalObjects: payload.totalObjects,
      storeys: payload.storeys,
      types: payload.types,
    } satisfies ProjectFacetsResponse;
  }

  function getSceneEntries() {
    return Array.from(sceneEntriesRef.current.values());
  }

  function destroySceneModels() {
    const viewer = viewerRef.current;

    for (const entry of sceneEntriesRef.current.values()) {
      entry.model.destroy();
      viewer?.metaScene.metaModels[entry.modelId]?.destroy();
    }

    sceneEntriesRef.current.clear();
  }

  const getBaseVisibleObjectIds = useCallback(() => {
    const entries = getSceneEntries();

    if (entries.length === 0) {
      return [] as string[];
    }

    if (activeProject && activeProject.files.length > 0) {
      if (viewMode === "per-file") {
        if (!activeProjectFileId) {
          return [] as string[];
        }

        return (
          sceneEntriesRef.current.get(activeProjectFileId)?.objectIds ?? []
        );
      }

      return entries
        .filter(
          (entry) =>
            !entry.projectFileId ||
            fileVisibility[entry.projectFileId] !== false,
        )
        .flatMap((entry) => entry.objectIds);
    }

    return entries.flatMap((entry) => entry.objectIds);
  }, [activeProject, activeProjectFileId, fileVisibility, viewMode]);

  const applySceneVisibility = useCallback(
    (matchedObjectIds?: string[] | null) => {
      const viewer = viewerRef.current;

      if (!viewer) {
        return;
      }

      const baseVisibleIds = getBaseVisibleObjectIds();
      const matchedIdSet = new Set((matchedObjectIds ?? []).map(String));
      const visibleIds =
        matchedObjectIds && matchedObjectIds.length > 0
          ? baseVisibleIds.filter((objectId) =>
              matchedIdSet.has(String(objectId)),
            )
          : baseVisibleIds;

      viewer.scene.setObjectsVisible(viewer.scene.objectIds, false);

      if (visibleIds.length > 0) {
        viewer.scene.setObjectsVisible(visibleIds, true);
      }
    },
    [getBaseVisibleObjectIds],
  );

  async function loadSceneEntry(
    params: LoadXKTModel,
    options: {
      key: string;
      modelId: string;
      label: string;
      projectFileId: string | null;
      fileName: string | null;
    },
  ) {
    const viewer = viewerRef.current;
    const loader = loaderRef.current;

    if (!viewer || !loader) {
      throw new Error("Le viewer n'est pas encore prêt.");
    }

    const previousObjectIds = new Set(viewer.scene.objectIds.map(String));
    const previousMetaObjectIds = new Set(
      Object.keys(viewer.metaScene.metaObjects ?? {}),
    );

    return await new Promise<SceneEntry>((resolve, reject) => {
      try {
        const model = loader.load({
          edges: true,
          reuseGeometries: true,
          ...params,
          id: options.modelId,
        });

        model.on("loaded", () => {
          const objectIds = viewer.scene.objectIds
            .map(String)
            .filter((objectId) => !previousObjectIds.has(objectId));
          const metaObjectIds = Object.keys(
            viewer.metaScene.metaObjects ?? {},
          ).filter((metaObjectId) => !previousMetaObjectIds.has(metaObjectId));

          resolve({
            key: options.key,
            modelId: options.modelId,
            label: options.label,
            model,
            objectIds,
            metaObjectIds,
            projectFileId: options.projectFileId,
            fileName: options.fileName,
          });
        });

        model.on("error", (message: unknown) => {
          const errorMessage =
            typeof message === "string"
              ? message
              : "Impossible de charger ce modèle XKT.";
          reject(new Error(errorMessage));
        });
      } catch (caughtError) {
        const errorMessage =
          caughtError instanceof Error
            ? caughtError.message
            : "Erreur inconnue pendant le chargement.";
        reject(new Error(errorMessage));
      }
    });
  }

  async function syncCurrentProjectIndex(project: ProjectDetail) {
    const viewer = viewerRef.current;

    if (!viewer) {
      throw new Error("Le viewer n'est pas prêt pour indexer ce projet.");
    }

    const sceneEntries = getSceneEntries().filter(
      (entry): entry is SceneEntry & { projectFileId: string } =>
        Boolean(entry.projectFileId),
    );

    const objects = sceneEntries.flatMap((entry) =>
      extractIndexedObjects(
        viewer.metaScene.metaObjects ?? {},
        entry.metaObjectIds,
        entry.projectFileId,
      ),
    );

    const response = await fetch(`/api/projects/${project.id}/index`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        objects,
        message:
          objects.length > 0
            ? `${objects.length} objets indexés pour ${project.name}.`
            : "Aucune métadonnée d'objet détectée dans cette maquette XKT.",
      }),
    });
    const payload = await parseJsonResponse<
      { message?: string; objectCount?: number; status?: string } & ApiError
    >(response);

    if (!response.ok) {
      throw new Error(payload?.error ?? "Impossible d'indexer ce projet.");
    }

    setStatus(
      payload?.message ?? `${project.name} indexé (${objects.length} objets).`,
    );
  }

  async function finalizeLoadedScene(descriptor: SourceDescriptor) {
    const viewer = viewerRef.current;

    if (!viewer) {
      return;
    }

    await new Promise<void>((resolve) => {
      viewer.cameraFlight.flyTo(viewer.scene, () => resolve());
    });

    setSourceDescriptor(descriptor);
    setStatus(`${descriptor.label} chargé.`);
  }

  async function loadStandaloneSource(
    params: LoadXKTModel,
    descriptor: SourceDescriptor,
  ) {
    destroySceneModels();
    resetProjectContext();
    setSourceDescriptor(null);
    setError(null);
    setIsLoading(true);
    setStatus(`Chargement de ${descriptor.label}...`);

    try {
      const entry = await loadSceneEntry(params, {
        key: "standalone",
        modelId: `standalone-${Date.now()}`,
        label: descriptor.label,
        projectFileId: null,
        fileName: null,
      });

      sceneEntriesRef.current = new Map([[entry.key, entry]]);
      await finalizeLoadedScene(descriptor);
    } catch (caughtError) {
      destroySceneModels();
      const errorMessage =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible de charger ce modèle XKT.";
      setError(errorMessage);
      setStatus("Le chargement a échoué.");
      throw caughtError;
    } finally {
      setIsLoading(false);
    }
  }

  async function loadPersistedProject(
    initialProject: ProjectDetail,
    options?: { forceReindex?: boolean },
  ) {
    destroySceneModels();
    resetProjectContext();
    setSourceDescriptor(null);
    setError(null);
    setIsLoading(true);
    setStatus(`Chargement de ${initialProject.name}...`);

    try {
      const sceneEntries: SceneEntry[] = [];

      for (const [index, file] of initialProject.files.entries()) {
        setStatus(
          `Chargement du fichier ${index + 1}/${initialProject.files.length}: ${file.fileName}`,
        );

        const entry = await loadSceneEntry(
          {
            src: file.url,
          },
          {
            key: file.id,
            modelId: `project-${initialProject.id}-${file.id}`,
            label: file.fileName,
            projectFileId: file.id,
            fileName: file.fileName,
          },
        );

        sceneEntries.push(entry);
      }

      sceneEntriesRef.current = new Map(
        sceneEntries.map((entry) => [entry.key, entry]),
      );

      let resolvedProject = initialProject;
      const needsFileAwareIndex =
        initialProject.objectCount > 0 &&
        initialProject.files.some((file) => file.objectCount === 0);

      if (
        options?.forceReindex ||
        needsFileAwareIndex ||
        initialProject.latestImportStatus !== "READY" ||
        initialProject.objectCount === 0
      ) {
        setStatus(`Indexation de ${initialProject.name}...`);
        await syncCurrentProjectIndex(initialProject);
        resolvedProject = await fetchProjectDetail(initialProject.id);
      }

      setActiveProjectId(resolvedProject.id);
      setActiveProject(resolvedProject);
      setActiveProjectFileId(resolvedProject.files[0]?.id ?? null);
      setFileVisibility(
        Object.fromEntries(
          resolvedProject.files.map((file) => [file.id, true] as const),
        ),
      );
      await finalizeLoadedScene({
        label: resolvedProject.name,
        detail: describeProject(resolvedProject),
      });
      await fetchProjects(resolvedProject.id);
    } catch (caughtError) {
      destroySceneModels();
      const errorMessage =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible d'ouvrir ce projet.";
      setProjectsError(errorMessage);
      setError(errorMessage);
      setStatus("Le chargement a échoué.");
    } finally {
      setIsLoading(false);
    }
  }

  async function persistProjectFromLocalFiles(files: File[]) {
    const sortedFiles = sortFilesByName(files);
    const inferredProjectName = inferProjectName(sortedFiles, projectName);

    setIsPersistingProject(true);
    setProjectsError(null);
    setError(null);

    try {
      const formData = new FormData();
      formData.set("name", inferredProjectName);
      for (const file of sortedFiles) {
        formData.append("files", file);
      }

      const response = await fetch("/api/projects", {
        method: "POST",
        body: formData,
      });
      const payload = await parseJsonResponse<
        { project: ProjectDetail } & ApiError
      >(response);

      if (!response.ok || !payload?.project) {
        throw new Error(
          payload?.error ?? "Impossible d'enregistrer ce projet.",
        );
      }

      startTransition(() => {
        setProjectName("");
        setSelectedProjectId(payload.project.id);
      });

      await loadPersistedProject(payload.project, { forceReindex: true });
    } catch (caughtError) {
      const errorMessage =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible d'enregistrer ce projet.";
      setProjectsError(errorMessage);
      setError(errorMessage);
    } finally {
      setIsPersistingProject(false);
    }
  }

  async function handleLocalFiles(files: File[]) {
    const xktFiles = files.filter((file) =>
      file.name.toLowerCase().endsWith(".xkt"),
    );

    if (xktFiles.length === 0) {
      setError("Sélectionne au moins un fichier avec l'extension .xkt.");
      return;
    }

    await persistProjectFromLocalFiles(xktFiles);
  }

  async function handleRemoteSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedUrl = remoteUrl.trim();

    if (!trimmedUrl) {
      setError("Renseigne une URL .xkt ou un manifest .json.");
      return;
    }

    const isManifest = trimmedUrl.toLowerCase().endsWith(".json");

    try {
      await loadStandaloneSource(
        isManifest
          ? { manifestSrc: trimmedUrl }
          : {
              src: trimmedUrl,
            },
        {
          label: isManifest ? "Manifest distant" : "Modèle distant",
          detail: trimmedUrl,
        },
      );
    } catch {
      return;
    }
  }

  function focusCurrentModel() {
    const viewer = viewerRef.current;

    if (!viewer) {
      return;
    }

    if (activeProjectId && viewMode === "overview") {
      viewer.cameraFlight.flyTo(viewer.scene);
      return;
    }

    const focusTarget =
      viewMode === "per-file" && activeProjectFileId
        ? sceneEntriesRef.current.get(activeProjectFileId)?.model
        : getSceneEntries()[0]?.model;

    viewer.cameraFlight.flyTo(focusTarget ?? viewer.scene);
  }

  function clearScene() {
    destroySceneModels();
    resetProjectContext();
    setSourceDescriptor(null);
    setError(null);
    setStatus("Scène vidée. Chargez un nouveau fichier .xkt.");
  }

  async function openStoredProject(projectId: string) {
    setProjectsError(null);
    setError(null);

    try {
      const project = await fetchProjectDetail(projectId);
      await loadPersistedProject(project);
    } catch (caughtError) {
      const errorMessage =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible d'ouvrir ce projet.";
      setProjectsError(errorMessage);
      setError(errorMessage);
    }
  }

  const filterResultsToVisibleScope = useCallback(
    (payload: ProjectObjectsResponse) => {
      const visibleObjectIds = new Set(getBaseVisibleObjectIds());
      const filteredItems = payload.items.filter((item) => {
        if (viewMode === "per-file" && activeProjectFileId) {
          return item.projectFileId === activeProjectFileId;
        }

        if (item.projectFileId) {
          return fileVisibility[item.projectFileId] !== false;
        }

        return true;
      });
      const filteredMatchedObjectIds = payload.matchedObjectIds.filter(
        (objectId) => visibleObjectIds.has(objectId),
      );

      return {
        total:
          filteredMatchedObjectIds.length === payload.matchedObjectIds.length
            ? payload.total
            : filteredMatchedObjectIds.length,
        matchedObjectIds: filteredMatchedObjectIds,
        items: filteredItems,
      } satisfies ProjectObjectsResponse;
    },
    [activeProjectFileId, fileVisibility, getBaseVisibleObjectIds, viewMode],
  );

  useEffect(() => {
    let cancelled = false;

    async function initViewer() {
      if (!canvasRef.current) {
        return;
      }

      const [{ Viewer }, { XKTLoaderPlugin }] = await Promise.all([
        import("@xeokit/xeokit-sdk/src/viewer/Viewer.js"),
        import("@xeokit/xeokit-sdk/src/plugins/XKTLoaderPlugin/XKTLoaderPlugin.js"),
      ]);

      if (cancelled || !canvasRef.current) {
        return;
      }

      const viewer = new Viewer({
        canvasElement: canvasRef.current,
        transparent: true,
        antialias: true,
        alphaDepthMask: false,
        dtxEnabled: true,
      });

      viewer.camera.eye = [18, 14, 18];
      viewer.camera.look = [0, 0, 0];
      viewer.camera.up = [0, 1, 0];
      viewer.cameraFlight.duration = 0.9;

      const loader = new XKTLoaderPlugin(viewer, {
        reuseGeometries: true,
        dataSource: {
          getManifest(manifestSrc, ok, error) {
            fetchJSONResource(manifestSrc).then(ok).catch(error);
          },
          getMetaModel(metaModelSrc, ok, error) {
            fetchJSONResource(metaModelSrc).then(ok).catch(error);
          },
          getXKT(src, ok, error) {
            fetchArrayBufferResource(src).then(ok).catch(error);
          },
        },
      });

      viewerRef.current = viewer;
      loaderRef.current = loader;
      setViewerReady(true);
      setStatus(
        "Viewer prêt. Importez des fichiers .xkt ou ouvrez un projet indexé.",
      );
    }

    initViewer().catch((caughtError) => {
      const errorMessage =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible d'initialiser xeokit.";
      setError(errorMessage);
      setStatus("Le viewer n'a pas pu être initialisé.");
    });

    return () => {
      cancelled = true;
      destroySceneModels();
      loaderRef.current?.destroy();
      loaderRef.current = null;
      viewerRef.current?.destroy();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    if (
      viewMode === "per-file" &&
      activeProject &&
      activeProject.files.length > 0 &&
      !activeProjectFileId
    ) {
      setActiveProjectFileId(activeProject.files[0].id);
    }
  }, [activeProject, activeProjectFileId, viewMode]);

  useEffect(() => {
    if (!activeProjectId) {
      setFacets(EMPTY_FACETS);
      setObjectResults(null);
      return;
    }

    if (viewMode === "per-file" && !activeProjectFileId) {
      setFacets(EMPTY_FACETS);
      setObjectResults(null);
      return;
    }

    let cancelled = false;
    setFacetsLoading(true);

    void fetchProjectFacets(
      activeProjectId,
      viewMode === "per-file" ? (activeProjectFileId ?? undefined) : undefined,
    )
      .then((payload) => {
        if (!cancelled) {
          setFacets(payload);
        }
      })
      .catch((caughtError) => {
        if (!cancelled) {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Impossible de charger les facettes.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setFacetsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeProjectFileId, activeProjectId, viewMode]);

  useEffect(() => {
    if (!viewerRef.current || !activeProjectId || isLoading) {
      return;
    }

    if (viewMode === "per-file" && !activeProjectFileId) {
      return;
    }

    if (!hasActiveProjectFilters) {
      setObjectResults(null);
      setFiltersLoading(false);
      return;
    }

    let cancelled = false;

    async function applyProjectFilters() {
      setFiltersLoading(true);

      try {
        const params = new URLSearchParams();

        if (deferredSearchQuery.trim()) {
          params.set("q", deferredSearchQuery.trim());
        }
        if (currentFilterState.selectedStorey) {
          params.set("storey", currentFilterState.selectedStorey);
        }
        if (currentFilterState.selectedType) {
          params.set("type", currentFilterState.selectedType);
        }
        if (currentFilterState.propertyKey.trim()) {
          params.set("propertyKey", currentFilterState.propertyKey.trim());
        }
        if (deferredPropertyValue.trim()) {
          params.set("propertyValue", deferredPropertyValue.trim());
        }
        if (viewMode === "per-file" && activeProjectFileId) {
          params.set("fileId", activeProjectFileId);
        }

        params.set("take", "1000");

        const response = await fetch(
          `/api/projects/${activeProjectId}/objects?${params.toString()}`,
          { cache: "no-store" },
        );
        const payload = await parseJsonResponse<
          ProjectObjectsResponse & ApiError
        >(response);

        if (!response.ok || !payload) {
          throw new Error(
            payload?.error ??
              "Impossible d'appliquer les filtres sur le projet.",
          );
        }

        if (cancelled) {
          return;
        }

        setObjectResults(filterResultsToVisibleScope(payload));
      } catch (caughtError) {
        if (!cancelled) {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Impossible d'appliquer les filtres sur le projet.",
          );
        }
      } finally {
        if (!cancelled) {
          setFiltersLoading(false);
        }
      }
    }

    void applyProjectFilters();

    return () => {
      cancelled = true;
    };
  }, [
    activeProjectFileId,
    activeProjectId,
    currentFilterState.propertyKey,
    currentFilterState.selectedStorey,
    currentFilterState.selectedType,
    deferredPropertyValue,
    deferredSearchQuery,
    fileVisibility,
    filterResultsToVisibleScope,
    hasActiveProjectFilters,
    isLoading,
    viewMode,
  ]);

  useEffect(() => {
    if (!viewerRef.current || isLoading) {
      return;
    }

    if (hasActiveProjectFilters) {
      applySceneVisibility(objectResults?.matchedObjectIds ?? []);
      return;
    }

    applySceneVisibility(null);
  }, [
    activeProject,
    activeProjectFileId,
    fileVisibility,
    hasActiveProjectFilters,
    isLoading,
    objectResults,
    applySceneVisibility,
    viewMode,
  ]);

  const hasProjectFiles = Boolean(
    activeProject && activeProject.files.length > 0,
  );
  const shouldShowModeControls = Boolean(
    activeProject && activeProject.files.length > 1,
  );
  const effectiveTab =
    activeTab === "explorer" && !hasProjectFiles ? "charger" : activeTab;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-white">
      {/* Hidden file input — rendered unconditionally to preserve the ref */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xkt"
        multiple
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length === 0) return;
          void handleLocalFiles(files);
        }}
      />

      {/* ===== TOP BAR ===== */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-slate-900/90 px-4 backdrop-blur">
        <button
          type="button"
          aria-label={sidebarOpen ? "Fermer le panneau" : "Ouvrir le panneau"}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/70 hover:bg-white/10"
          onClick={() => setSidebarOpen((prev) => !prev)}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <rect y="3" width="18" height="1.5" rx="0.75" fill="currentColor" />
            <rect
              y="8.25"
              width="18"
              height="1.5"
              rx="0.75"
              fill="currentColor"
            />
            <rect
              y="13.5"
              width="18"
              height="1.5"
              rx="0.75"
              fill="currentColor"
            />
          </svg>
        </button>
        <span className="font-semibold text-white">Dalika XKT</span>
        <div className="flex flex-1 justify-center">
          {activeProject ? (
            <div className="flex items-center gap-2 rounded-full border border-white/12 bg-white/8 px-3 py-1">
              <span className="text-sm font-medium text-white">
                {activeProject.name}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.2em] ${statusPillClass(activeProject.latestImportStatus)}`}
              >
                {activeProject.latestImportStatus}
              </span>
            </div>
          ) : (
            <span className="text-sm text-white/30">Aucun projet actif</span>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!viewerReady || isLoading || isPersistingProject}
            onClick={focusCurrentModel}
            className="rounded-full border border-white/15 bg-white/8 px-4 py-1.5 text-sm font-medium text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Recentrer
          </button>
          <button
            type="button"
            disabled={
              !viewerReady ||
              isLoading ||
              isPersistingProject ||
              !sourceDescriptor
            }
            onClick={clearScene}
            className="rounded-full border border-white/15 bg-white/8 px-4 py-1.5 text-sm font-medium text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Vider la scène
          </button>
        </div>
      </header>

      {/* ===== BODY ===== */}
      <div className="flex flex-1 overflow-hidden">
        {/* ===== LEFT SIDEBAR ===== */}
        <aside
          className={`flex shrink-0 flex-col border-r border-white/8 bg-slate-900 transition-[width] duration-200 ${
            sidebarOpen ? "w-72" : "w-0 overflow-hidden"
          }`}
        >
          {/* Tab switcher */}
          <div
            className="flex shrink-0 gap-1 border-b border-white/8 px-2 pt-2"
            role="tablist"
          >
            {(["charger", "projets", "explorer"] as const).map((tab) => {
              const labels: Record<typeof tab, string> = {
                charger: "Charger",
                projets: "Projets",
                explorer: "Explorer",
              };
              const isDisabled = tab === "explorer" && !hasProjectFiles;
              return (
                <button
                  key={tab}
                  role="tab"
                  aria-selected={effectiveTab === tab}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => setActiveTab(tab)}
                  className={`flex-1 rounded-t-xl px-2 py-2 text-sm font-medium transition ${
                    effectiveTab === tab
                      ? "bg-slate-800 text-white"
                      : "text-white/50 hover:bg-white/6 hover:text-white/80"
                  } disabled:cursor-not-allowed disabled:opacity-30`}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>

          {/* Tab content — scrollable */}
          <div className="flex-1 overflow-y-auto" role="tabpanel">
            {/* ===== CHARGER TAB ===== */}
            {effectiveTab === "charger" && (
              <div className="space-y-4 p-4">
                {/* Project name */}
                <div>
                  <label
                    className="mb-1.5 block text-xs font-medium text-white/60"
                    htmlFor="project-name"
                  >
                    Nom du projet
                  </label>
                  <input
                    id="project-name"
                    type="text"
                    value={projectName}
                    onChange={(event) => setProjectName(event.target.value)}
                    placeholder="Nom de la maquette"
                    className="min-h-10 w-full rounded-xl border border-white/12 bg-white/6 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent"
                  />
                </div>

                {/* File + demo buttons */}
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={!viewerReady || isLoading || isPersistingProject}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-10 items-center justify-center rounded-xl bg-white text-sm font-medium text-slate-950 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isPersistingProject
                      ? "Création du projet..."
                      : "Choisir des fichiers .xkt"}
                  </button>
                  <button
                    type="button"
                    disabled={!viewerReady || isLoading || isPersistingProject}
                    onClick={() => {
                      setRemoteUrl(DEMO_MANIFEST_URL);
                      void loadStandaloneSource(
                        { manifestSrc: DEMO_MANIFEST_URL },
                        {
                          label: "Karhumaki Bridge",
                          detail: "Démo xeokit distante",
                        },
                      ).catch(() => {
                        return;
                      });
                    }}
                    className="inline-flex min-h-10 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-sm font-medium text-white hover:bg-white/14 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Charger la démo
                  </button>
                </div>

                {/* Remote URL form */}
                <form
                  className="space-y-2"
                  onSubmit={(event) => void handleRemoteSubmit(event)}
                >
                  <label
                    className="block text-xs font-medium text-white/60"
                    htmlFor="remote-url"
                  >
                    URL distante
                  </label>
                  <input
                    id="remote-url"
                    type="url"
                    value={remoteUrl}
                    onChange={(event) => setRemoteUrl(event.target.value)}
                    placeholder="https://.../model.xkt ou manifest.json"
                    className="min-h-10 w-full rounded-xl border border-white/12 bg-white/6 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent"
                  />
                  <button
                    type="submit"
                    disabled={
                      !viewerReady ||
                      isLoading ||
                      isPersistingProject ||
                      !remoteUrl.trim()
                    }
                    className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-accent text-sm font-medium text-white hover:bg-[#005c65] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Charger l&apos;URL
                  </button>
                </form>

                {/* Hint text */}
                {!error && (
                  <p className="text-xs leading-5 text-white/30">
                    Les chargements distants dépendent du CORS du serveur cible.
                  </p>
                )}

                {/* Error display */}
                {error ? (
                  <p className="rounded-xl border border-rose-400/30 bg-rose-950/40 px-3 py-2 text-sm leading-6 text-rose-300">
                    {error}
                  </p>
                ) : null}
              </div>
            )}

            {/* ===== PROJETS TAB ===== */}
            {effectiveTab === "projets" && (
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wide text-white/60">
                    Projets indexés
                  </span>
                  <span className="rounded-full border border-white/12 bg-white/6 px-2 py-0.5 font-mono text-xs text-white/50">
                    {projects.length}
                  </span>
                </div>

                {projectsLoading ? (
                  <p className="text-sm text-white/40">
                    Chargement des projets...
                  </p>
                ) : projects.length === 0 ? (
                  <p className="text-sm leading-6 text-white/40">
                    Aucun projet persistant. Importez des fichiers `.xkt` pour
                    commencer.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {projects.map((project) => {
                      const isActive = activeProjectId === project.id;
                      return (
                        <button
                          key={project.id}
                          type="button"
                          className={`w-full rounded-2xl border px-3 py-2.5 text-left transition hover:-translate-y-0.5 ${
                            isActive
                              ? "border-accent/45 bg-accent/12"
                              : "border-white/10 bg-white/5 hover:bg-white/9"
                          }`}
                          onClick={() => {
                            setSelectedProjectId(project.id);
                            void openStoredProject(project.id);
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-white">
                              {project.name}
                            </p>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.2em] ${statusPillClass(project.latestImportStatus)}`}
                            >
                              {project.latestImportStatus}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-white/40">
                            {describeProject(project)}
                          </p>
                          {project.latestImportMessage ? (
                            <p className="mt-1 text-xs leading-5 text-white/30">
                              {project.latestImportMessage}
                            </p>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {projectsError ? (
                  <p className="rounded-xl border border-rose-400/30 bg-rose-950/40 px-3 py-2 text-sm text-rose-300">
                    {projectsError}
                  </p>
                ) : null}
              </div>
            )}

            {/* ===== EXPLORER TAB ===== */}
            {effectiveTab === "explorer" && hasProjectFiles && (
              <div className="space-y-4 p-4">
                {/* Mode toggle */}
                {shouldShowModeControls ? (
                  <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-white/5 p-1">
                    <button
                      type="button"
                      className={`rounded-xl px-3 py-2 text-sm font-medium transition ${
                        viewMode === "overview"
                          ? "bg-slate-950 text-white"
                          : "text-white/50 hover:text-white"
                      }`}
                      onClick={() => {
                        setViewMode("overview");
                        setFileVisibility(
                          Object.fromEntries(
                            (activeProject?.files ?? []).map((f) => [
                              f.id,
                              true,
                            ]),
                          ),
                        );
                      }}
                    >
                      Vue d&apos;ensemble
                    </button>
                    <button
                      type="button"
                      className={`rounded-xl px-3 py-2 text-sm font-medium transition ${
                        viewMode === "per-file"
                          ? "bg-slate-950 text-white"
                          : "text-white/50 hover:text-white"
                      }`}
                      onClick={() => {
                        setViewMode("per-file");
                        const fallbackId =
                          activeProjectFileId ??
                          activeProject?.files[0]?.id ??
                          null;
                        if (!fallbackId || !activeProject) return;
                        setActiveProjectFileId(fallbackId);
                        setFileVisibility(
                          Object.fromEntries(
                            activeProject.files.map((f) => [
                              f.id,
                              f.id === fallbackId,
                            ]),
                          ),
                        );
                      }}
                    >
                      Vue séparée
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-400/20 bg-emerald-900/20 px-3 py-2 text-xs text-emerald-300/80">
                    Ce projet ne contient qu&apos;un seul XKT.
                  </div>
                )}

                {/* Files list */}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium uppercase tracking-wide text-white/40">
                    {activeProject?.files.length ?? 0} fichier
                    {(activeProject?.files.length ?? 0) > 1 ? "s" : ""}
                    {viewMode === "overview" && (
                      <button
                        type="button"
                        className="ml-2 text-accent hover:underline"
                        onClick={() => {
                          if (!activeProject) return;
                          setFileVisibility(
                            Object.fromEntries(
                              activeProject.files.map(
                                (f) => [f.id, true] as const,
                              ),
                            ),
                          );
                        }}
                      >
                        Tout afficher
                      </button>
                    )}
                  </p>
                  {activeProject?.files.map((file) => {
                    const isActive = activeProjectFileId === file.id;
                    const isVisible = fileVisibility[file.id] !== false;
                    return (
                      <div
                        key={file.id}
                        className={`rounded-2xl border px-3 py-2.5 ${
                          isActive
                            ? "border-accent/40 bg-accent/10"
                            : "border-white/10 bg-white/5"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-medium text-white">
                            {file.fileName}
                          </p>
                          <span className="shrink-0 rounded-full border border-white/10 bg-white/6 px-2 py-0.5 font-mono text-[0.6rem] uppercase text-white/40">
                            {isVisible ? "visible" : "masqué"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-white/30">
                          {formatBytes(file.size)} · {file.objectCount} objet
                          {file.objectCount > 1 ? "s" : ""}
                        </p>
                        <div className="mt-2 flex gap-1.5">
                          {viewMode === "overview" ? (
                            <button
                              type="button"
                              className="rounded-full border border-white/12 bg-white/8 px-3 py-1 text-xs font-medium text-white hover:bg-white/14"
                              onClick={() =>
                                setFileVisibility((prev) => ({
                                  ...prev,
                                  [file.id]: !(prev[file.id] !== false),
                                }))
                              }
                            >
                              {isVisible ? "Masquer" : "Afficher"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="rounded-full border border-white/12 bg-white/8 px-3 py-1 text-xs font-medium text-white hover:bg-white/14"
                              onClick={() => {
                                if (!activeProject) return;
                                setActiveProjectFileId(file.id);
                                setFileVisibility(
                                  Object.fromEntries(
                                    activeProject.files.map((f) => [
                                      f.id,
                                      f.id === file.id,
                                    ]),
                                  ),
                                );
                              }}
                            >
                              {isActive ? "Fichier actif" : "Activer"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="rounded-full border border-white/12 bg-white/8 px-3 py-1 text-xs font-medium text-white hover:bg-white/14"
                            onClick={() => {
                              if (!activeProject) return;
                              setViewMode("per-file");
                              setActiveProjectFileId(file.id);
                              setFileVisibility(
                                Object.fromEntries(
                                  activeProject.files.map((f) => [
                                    f.id,
                                    f.id === file.id,
                                  ]),
                                ),
                              );
                            }}
                          >
                            Isoler
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Filters section */}
                <div className="space-y-3 border-t border-white/8 pt-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-white/40">
                    Filtres
                  </p>

                  <input
                    type="search"
                    value={currentFilterState.searchQuery}
                    onChange={(event) =>
                      updateCurrentFilters((prev) => ({
                        ...prev,
                        searchQuery: event.target.value,
                      }))
                    }
                    placeholder={
                      viewMode === "per-file"
                        ? "Nom ou ID dans ce fichier"
                        : "Nom ou identifiant objet"
                    }
                    disabled={!activeProjectId || isLoading}
                    className="min-h-10 w-full rounded-xl border border-white/12 bg-white/6 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent disabled:opacity-40"
                  />

                  <select
                    value={currentFilterState.selectedStorey}
                    onChange={(event) =>
                      updateCurrentFilters((prev) => ({
                        ...prev,
                        selectedStorey: event.target.value,
                      }))
                    }
                    disabled={!activeProjectId || isLoading || facetsLoading}
                    className="min-h-10 w-full appearance-none rounded-xl border border-white/12 bg-slate-800 px-3 text-sm text-white outline-none focus:border-accent disabled:opacity-40"
                  >
                    <option value="">Tous les niveaux</option>
                    {facets.storeys.map((storey) => (
                      <option key={storey} value={storey}>
                        {storey}
                      </option>
                    ))}
                  </select>

                  <select
                    value={currentFilterState.selectedType}
                    onChange={(event) =>
                      updateCurrentFilters((prev) => ({
                        ...prev,
                        selectedType: event.target.value,
                      }))
                    }
                    disabled={!activeProjectId || isLoading || facetsLoading}
                    className="min-h-10 w-full appearance-none rounded-xl border border-white/12 bg-slate-800 px-3 text-sm text-white outline-none focus:border-accent disabled:opacity-40"
                  >
                    <option value="">Tous les types IFC</option>
                    {facets.types.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={currentFilterState.propertyKey}
                      onChange={(event) =>
                        updateCurrentFilters((prev) => ({
                          ...prev,
                          propertyKey: event.target.value,
                        }))
                      }
                      placeholder="Propriété"
                      disabled={!activeProjectId || isLoading}
                      className="min-h-10 rounded-xl border border-white/12 bg-white/6 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent disabled:opacity-40"
                    />
                    <input
                      type="text"
                      value={currentFilterState.propertyValue}
                      onChange={(event) =>
                        updateCurrentFilters((prev) => ({
                          ...prev,
                          propertyValue: event.target.value,
                        }))
                      }
                      placeholder="Valeur"
                      disabled={!activeProjectId || isLoading}
                      className="min-h-10 rounded-xl border border-white/12 bg-white/6 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent disabled:opacity-40"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-white/35">
                      {facets.totalObjects} objets disponibles
                    </p>
                    <button
                      type="button"
                      disabled={!activeProjectId || !hasActiveProjectFilters}
                      onClick={clearCurrentProjectFilters}
                      className="rounded-full border border-white/12 bg-white/8 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/14 disabled:opacity-40"
                    >
                      Réinitialiser
                    </button>
                  </div>

                  {facetsLoading ? (
                    <p className="text-xs text-white/40">
                      Préparation des filtres...
                    </p>
                  ) : null}

                  {filtersLoading ? (
                    <p className="text-xs text-white/40">
                      Filtrage en cours...
                    </p>
                  ) : objectResults ? (
                    <div className="space-y-1.5 rounded-2xl border border-white/10 bg-white/5 p-3">
                      <p className="text-xs font-medium text-white/60">
                        {objectResults.total} objet
                        {objectResults.total > 1 ? "s" : ""} correspondent
                        {objectResults.total > objectResults.items.length
                          ? ` (${objectResults.items.length} affichés)`
                          : ""}
                      </p>
                      {objectResults.items
                        .slice(0, 8)
                        .map((item: ProjectObjectListItem) => (
                          <div
                            key={`${item.projectFileId ?? "global"}-${item.objectId}`}
                            className="rounded-xl border border-white/8 bg-white/4 px-2.5 py-2"
                          >
                            <p className="truncate text-xs font-medium text-white">
                              {item.name ?? item.objectId}
                            </p>
                            <p className="mt-0.5 text-[0.65rem] text-white/35">
                              {item.type ?? "Type inconnu"}
                              {item.storeyName ? ` · ${item.storeyName}` : ""}
                            </p>
                          </div>
                        ))}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* ===== CANVAS AREA ===== */}
        <div
          className={`relative flex-1 overflow-hidden transition-all ${
            isDragging ? "ring-4 ring-inset ring-accent/50" : ""
          }`}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            if (
              event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              return;
            setIsDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            const files = Array.from(event.dataTransfer.files ?? []);
            if (files.length === 0) return;
            void handleLocalFiles(files);
          }}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.04),transparent_25%),radial-gradient(circle_at_bottom,rgba(0,109,119,0.14),transparent_32%)]" />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

          {/* Drag-and-drop prompt */}
          {!sourceDescriptor && !isLoading ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-md rounded-[1.6rem] border border-white/12 bg-slate-950/72 p-6 text-center text-white shadow-[0_0_80px_var(--viewer-glow)] backdrop-blur">
                <p className="font-mono text-[0.72rem] uppercase tracking-[0.26em] text-white/55">
                  Drag and drop
                </p>
                <h3 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">
                  Déposez un ou plusieurs fichiers `.xkt`
                </h3>
                <p className="mt-3 text-sm leading-7 text-white/70">
                  Chaque import local crée un projet persistant, puis charge
                  chaque XKT séparément pour permettre une vue d&apos;ensemble
                  et une vue isolée par fichier.
                </p>
              </div>
            </div>
          ) : null}

          {/* Bottom-left floating status */}
          {(sourceDescriptor ?? isLoading) ? (
            <div className="pointer-events-none absolute bottom-4 left-4 max-w-sm rounded-2xl border border-white/12 bg-slate-950/70 px-3 py-2 text-sm text-white/80 backdrop-blur">
              {status}
            </div>
          ) : null}

          {/* Top-right floating view mode badge */}
          <div className="pointer-events-none absolute right-4 top-4 rounded-full border border-white/12 bg-white/10 px-3 py-1 font-mono text-[0.68rem] uppercase tracking-[0.22em] text-white/80 backdrop-blur">
            {isLoading
              ? "loading"
              : sourceDescriptor
                ? viewMode === "per-file"
                  ? "single file focus"
                  : "overview"
                : "standby"}
          </div>
        </div>
      </div>
    </div>
  );
}
