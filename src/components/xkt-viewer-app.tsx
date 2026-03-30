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

export function XKTViewerShell() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-448 px-4 py-8 sm:px-8 lg:px-10 xl:px-12">
      <div className="relative w-full overflow-hidden rounded-4xl border border-black/10 bg-surface p-5 shadow-[0_30px_120px_rgba(15,23,42,0.16)] backdrop-blur-xl sm:p-8 lg:p-10">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.65),transparent_30%),radial-gradient(circle_at_bottom_right,rgba(0,109,119,0.12),transparent_28%)]" />
        <div className="relative grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)] xl:items-start 2xl:grid-cols-[300px_minmax(0,1fr)]">
          <section className="space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-3 py-1 text-[0.72rem] font-medium uppercase tracking-[0.24em] text-muted">
                <span className="h-2 w-2 rounded-full bg-accent" />
                Dalika XKT Viewer
              </div>
              <div className="space-y-3">
                <h1 className="max-w-sm text-4xl leading-none font-semibold tracking-[-0.04em] text-slate-950 sm:text-5xl">
                  Visualisez vos fichiers XKT dans Next.js.
                </h1>
                <p className="max-w-md text-sm leading-7 text-muted sm:text-base">
                  Interface client-only basée sur xeokit-sdk pour ouvrir des
                  maquettes XKT, les indexer en backend et préparer une
                  exploration par fichier et par objet.
                </p>
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-black/10 bg-surface-strong p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Charger et indexer
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Les imports locaux créent un projet persistant. Les URLs
                    distantes restent disponibles pour tester le viewer.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  booting
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 px-5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
                  disabled
                >
                  Choisir des fichiers .xkt
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-black/10 bg-white px-5 text-sm font-medium text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled
                >
                  Charger la démo
                </button>
              </div>

              <div className="mt-4 space-y-3">
                <label
                  className="block text-sm font-medium text-slate-900"
                  htmlFor="remote-url-shell"
                >
                  URL distante
                </label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    id="remote-url-shell"
                    type="url"
                    value=""
                    readOnly
                    placeholder="https://.../model.xkt ou .../model.xkt.manifest.json"
                    className="min-h-11 flex-1 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70"
                  />
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-accent px-5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
                    disabled
                  >
                    Charger l&apos;URL
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-black/10 bg-white/70 px-4 py-3">
              <div>
                <p className="font-mono text-[0.72rem] uppercase tracking-[0.22em] text-muted">
                  Contrôles scène
                </p>
                <p className="mt-1 text-sm text-slate-900">
                  Initialisation du viewer...
                </p>
              </div>
            </div>

            <div className="relative min-h-[62vh] overflow-hidden rounded-[1.75rem] border border-slate-900/80 bg-slate-950 shadow-[0_24px_70px_rgba(2,8,23,0.28)] lg:min-h-[72vh] 2xl:min-h-[78vh]">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.06),transparent_25%),radial-gradient(circle_at_bottom,rgba(0,109,119,0.18),transparent_32%)]" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="max-w-md rounded-[1.6rem] border border-white/12 bg-slate-950/72 p-6 text-center text-white shadow-[0_0_80px_var(--viewer-glow)] backdrop-blur">
                  <p className="font-mono text-[0.72rem] uppercase tracking-[0.26em] text-white/55">
                    Loading
                  </p>
                  <h3 className="mt-3 text-2xl font-semibold tracking-[-0.04em]">
                    Préparation du viewer
                  </h3>
                  <p className="mt-3 text-sm leading-7 text-white/70">
                    Le rendu interactif démarre côté client. Les projets
                    persistés pourront ensuite être explorés en vue
                    d&apos;ensemble ou fichier par fichier.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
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
  const visibleFileCount = countVisibleFiles(fileVisibility);
  const shouldShowModeControls = Boolean(
    activeProject && activeProject.files.length > 1,
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-448 px-4 py-8 sm:px-8 lg:px-10 xl:px-12">
      <div className="relative w-full overflow-hidden rounded-4xl border border-black/10 bg-surface p-5 shadow-[0_30px_120px_rgba(15,23,42,0.16)] backdrop-blur-xl sm:p-8 lg:p-10">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.65),transparent_30%),radial-gradient(circle_at_bottom_right,rgba(0,109,119,0.12),transparent_28%)]" />
        <div className="relative grid gap-6 xl:grid-cols-[340px_minmax(0,1fr)] xl:items-start 2xl:grid-cols-[320px_minmax(0,1fr)]">
          <section className="space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-3 py-1 text-[0.72rem] font-medium uppercase tracking-[0.24em] text-muted">
                <span className="h-2 w-2 rounded-full bg-accent" />
                Dalika XKT Viewer
              </div>
              <div className="space-y-3">
                <h1 className="max-w-sm text-4xl leading-none font-semibold tracking-[-0.04em] text-slate-950 sm:text-5xl">
                  Explorez vos maquettes XKT, fichier par fichier.
                </h1>
                <p className="max-w-md text-sm leading-7 text-muted sm:text-base">
                  Vue d&apos;ensemble pour tout le projet, ou vue séparée pour
                  se concentrer sur un seul fichier XKT avec ses propres
                  filtres.
                </p>
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-black/10 bg-surface-strong p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Charger et indexer
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Un import local crée un projet persistant, puis charge
                    chaque XKT comme une unité séparée dans la scène.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  {viewerReady ? "viewer ready" : "booting"}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <label
                  className="block text-sm font-medium text-slate-900"
                  htmlFor="project-name"
                >
                  Nom du projet
                </label>
                <input
                  id="project-name"
                  type="text"
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  placeholder="Nom de la maquette à persister"
                  className="min-h-11 w-full rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent"
                />
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xkt"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = "";

                    if (files.length === 0) {
                      return;
                    }

                    void handleLocalFiles(files);
                  }}
                />
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 px-5 text-sm font-medium text-white hover:-translate-y-0.5 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  disabled={!viewerReady || isLoading || isPersistingProject}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isPersistingProject
                    ? "Création du projet..."
                    : "Choisir des fichiers .xkt"}
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-black/10 bg-white px-5 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 hover:bg-black/2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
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
                >
                  Charger la démo
                </button>
              </div>

              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => void handleRemoteSubmit(event)}
              >
                <label
                  className="block text-sm font-medium text-slate-900"
                  htmlFor="remote-url"
                >
                  URL distante
                </label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    id="remote-url"
                    type="url"
                    value={remoteUrl}
                    onChange={(event) => setRemoteUrl(event.target.value)}
                    placeholder="https://.../model.xkt ou .../model.xkt.manifest.json"
                    className="min-h-11 flex-1 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-accent px-5 text-sm font-medium text-white hover:-translate-y-0.5 hover:bg-[#005c65] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                    disabled={
                      !viewerReady ||
                      isLoading ||
                      isPersistingProject ||
                      !remoteUrl.trim()
                    }
                  >
                    Charger l&apos;URL
                  </button>
                </div>
                <p className="text-xs leading-6 text-muted">
                  Les chargements distants dépendent du CORS du serveur cible.
                  Le mode fichier par fichier est complet pour les projets
                  locaux persistés.
                </p>
              </form>
            </div>

            <div className="rounded-[1.75rem] border border-black/10 bg-white/82 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Projets indexés
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Rouvrez une maquette persistée et retrouvez sa structure
                    XKT.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-slate-50 px-3 py-1 font-mono text-xs text-muted">
                  {projects.length} projet{projects.length > 1 ? "s" : ""}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {projectsLoading ? (
                  <p className="text-sm text-muted">
                    Chargement des projets...
                  </p>
                ) : projects.length === 0 ? (
                  <p className="text-sm leading-6 text-muted">
                    Aucun projet persistant pour l&apos;instant. Importez un lot
                    `.xkt` pour créer la première maquette indexée.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-auto pr-1">
                    {projects.map((project) => {
                      const isSelected = selectedProjectId === project.id;
                      const isActive = activeProjectId === project.id;

                      return (
                        <button
                          key={project.id}
                          type="button"
                          className={`w-full rounded-3xl border px-4 py-3 text-left transition hover:-translate-y-0.5 ${
                            isSelected || isActive
                              ? "border-accent/45 bg-accent/6"
                              : "border-black/10 bg-white"
                          }`}
                          onClick={() => {
                            setSelectedProjectId(project.id);
                            void openStoredProject(project.id);
                          }}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-slate-950">
                                {project.name}
                              </p>
                              <p className="mt-1 text-xs leading-5 text-muted">
                                {describeProject(project)}
                              </p>
                            </div>
                            <span
                              className={`rounded-full border px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.2em] ${statusPillClass(
                                project.latestImportStatus,
                              )}`}
                            >
                              {project.latestImportStatus}
                            </span>
                          </div>
                          <p className="mt-2 text-xs leading-5 text-muted">
                            {project.latestImportMessage ??
                              "Projet prêt à être chargé dans le viewer."}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {projectsError ? (
                  <p className="text-sm leading-6 text-[#8f2d16]">
                    Erreur projets: {projectsError}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-black/10 bg-white/82 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Explorer les XKT
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Choisissez votre mode de lecture puis pilotez les fichiers
                    du projet actif.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  {hasProjectFiles
                    ? `${activeProject?.files.length ?? 0} fichiers`
                    : "inactive"}
                </div>
              </div>

              {hasProjectFiles ? (
                <div className="mt-4 space-y-4">
                  {shouldShowModeControls ? (
                    <div className="grid grid-cols-2 gap-2 rounded-3xl border border-black/10 bg-slate-50/70 p-1.5">
                      <button
                        type="button"
                        className={`rounded-[1.1rem] px-4 py-2.5 text-sm font-medium transition ${
                          viewMode === "overview"
                            ? "bg-slate-950 text-white"
                            : "text-slate-700 hover:bg-white"
                        }`}
                        onClick={() => {
                          setViewMode("overview");
                          setFileVisibility(
                            Object.fromEntries(
                              (activeProject?.files ?? []).map((file) => [
                                file.id,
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
                        className={`rounded-[1.1rem] px-4 py-2.5 text-sm font-medium transition ${
                          viewMode === "per-file"
                            ? "bg-slate-950 text-white"
                            : "text-slate-700 hover:bg-white"
                        }`}
                        onClick={() => {
                          setViewMode("per-file");
                          const fallbackFileId =
                            activeProjectFileId ??
                            activeProject?.files[0]?.id ??
                            null;

                          if (!fallbackFileId || !activeProject) {
                            return;
                          }

                          setActiveProjectFileId(fallbackFileId);
                          setFileVisibility(
                            Object.fromEntries(
                              activeProject.files.map((file) => [
                                file.id,
                                file.id === fallbackFileId,
                              ]),
                            ),
                          );
                        }}
                      >
                        Vue séparée
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-800">
                      Ce projet ne contient qu&apos;un seul XKT. La vue séparée
                      n&apos;est pas nécessaire.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-black/10 bg-slate-50/80 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-950">
                        {viewMode === "overview"
                          ? "Tous les XKT restent dans la scène"
                          : "Un seul XKT est visible à la fois"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-muted">
                        {viewMode === "overview"
                          ? `${visibleFileCount} fichier${visibleFileCount > 1 ? "s" : ""} visible${visibleFileCount > 1 ? "s" : ""}.`
                          : activeProjectFileId
                            ? `Fichier actif: ${activeProject?.files.find((file) => file.id === activeProjectFileId)?.fileName ?? "-"}`
                            : "Sélectionnez un fichier actif."}
                      </p>
                    </div>
                    {viewMode === "overview" ? (
                      <button
                        type="button"
                        className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25"
                        onClick={() => {
                          if (!activeProject) {
                            return;
                          }

                          setFileVisibility(
                            Object.fromEntries(
                              activeProject.files.map(
                                (file) => [file.id, true] as const,
                              ),
                            ),
                          );
                        }}
                      >
                        Tout afficher
                      </button>
                    ) : null}
                  </div>

                  <div className="max-h-72 space-y-2 overflow-auto pr-1">
                    {activeProject?.files.map((file) => {
                      const isActive = activeProjectFileId === file.id;
                      const isVisible = fileVisibility[file.id] !== false;

                      return (
                        <div
                          key={file.id}
                          className={`rounded-3xl border px-4 py-3 ${
                            isActive
                              ? "border-accent/45 bg-accent/6"
                              : "border-black/10 bg-white"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-slate-950">
                                {file.fileName}
                              </p>
                              <p className="mt-1 text-xs leading-5 text-muted">
                                {formatBytes(file.size)} · {file.objectCount}{" "}
                                objet
                                {file.objectCount > 1 ? "s" : ""}
                              </p>
                            </div>
                            <span className="rounded-full border border-black/10 bg-slate-50 px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.2em] text-muted">
                              {isVisible ? "visible" : "masqué"}
                            </span>
                          </div>

                          <div className="mt-3 flex flex-wrap gap-2">
                            {viewMode === "overview" ? (
                              <button
                                type="button"
                                className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25"
                                onClick={() =>
                                  setFileVisibility((previous) => ({
                                    ...previous,
                                    [file.id]: !(previous[file.id] !== false),
                                  }))
                                }
                              >
                                {isVisible ? "Masquer" : "Afficher"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25"
                                onClick={() => {
                                  if (!activeProject) {
                                    return;
                                  }

                                  setActiveProjectFileId(file.id);
                                  setFileVisibility(
                                    Object.fromEntries(
                                      activeProject.files.map((entry) => [
                                        entry.id,
                                        entry.id === file.id,
                                      ]),
                                    ),
                                  );
                                }}
                              >
                                {isActive
                                  ? "Fichier actif"
                                  : "Activer ce fichier"}
                              </button>
                            )}

                            <button
                              type="button"
                              className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25"
                              onClick={() => {
                                if (!activeProject) {
                                  return;
                                }

                                setViewMode("per-file");
                                setActiveProjectFileId(file.id);
                                setFileVisibility(
                                  Object.fromEntries(
                                    activeProject.files.map((entry) => [
                                      entry.id,
                                      entry.id === file.id,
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
                </div>
              ) : (
                <div className="mt-4 rounded-3xl border border-dashed border-black/12 bg-slate-50/70 px-4 py-4 text-sm leading-6 text-muted">
                  Ouvrez un projet persistant pour afficher ses fichiers XKT
                  séparément et piloter leur visibilité.
                </div>
              )}
            </div>

            <div className="rounded-[1.75rem] border border-black/10 bg-white/82 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Filtrer le contexte courant
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {viewMode === "per-file"
                      ? "Filtres appliqués au fichier actif. Chaque fichier mémorise ses réglages."
                      : "Filtres appliqués à la vue active du projet. Les fichiers masqués restent exclus visuellement."}
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  {activeProjectId ? "backend linked" : "inactive"}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <input
                  type="search"
                  value={currentFilterState.searchQuery}
                  onChange={(event) =>
                    updateCurrentFilters((previous) => ({
                      ...previous,
                      searchQuery: event.target.value,
                    }))
                  }
                  placeholder={
                    viewMode === "per-file"
                      ? "Nom ou identifiant dans ce fichier"
                      : "Nom ou identifiant objet"
                  }
                  disabled={!activeProjectId || isLoading}
                  className="min-h-11 w-full rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                />

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <select
                    value={currentFilterState.selectedStorey}
                    onChange={(event) =>
                      updateCurrentFilters((previous) => ({
                        ...previous,
                        selectedStorey: event.target.value,
                      }))
                    }
                    disabled={!activeProjectId || isLoading || facetsLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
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
                      updateCurrentFilters((previous) => ({
                        ...previous,
                        selectedType: event.target.value,
                      }))
                    }
                    disabled={!activeProjectId || isLoading || facetsLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                  >
                    <option value="">Tous les types IFC</option>
                    {facets.types.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <input
                    type="text"
                    value={currentFilterState.propertyKey}
                    onChange={(event) =>
                      updateCurrentFilters((previous) => ({
                        ...previous,
                        propertyKey: event.target.value,
                      }))
                    }
                    placeholder="Propriété, ex. external.FireRating"
                    disabled={!activeProjectId || isLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    value={currentFilterState.propertyValue}
                    onChange={(event) =>
                      updateCurrentFilters((previous) => ({
                        ...previous,
                        propertyValue: event.target.value,
                      }))
                    }
                    placeholder="Valeur recherchée"
                    disabled={!activeProjectId || isLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs leading-6 text-muted">
                    {activeProjectId
                      ? `${facets.totalObjects} objets disponibles dans le contexte courant.`
                      : "Chargez un projet persistant pour activer les filtres backend."}
                  </p>
                  <button
                    type="button"
                    className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                    disabled={!activeProjectId || !hasActiveProjectFilters}
                    onClick={clearCurrentProjectFilters}
                  >
                    Réinitialiser les filtres
                  </button>
                </div>

                {facetsLoading ? (
                  <p className="text-sm text-muted">
                    Préparation des filtres pour le contexte courant...
                  </p>
                ) : null}

                {filtersLoading ? (
                  <p className="text-sm text-muted">
                    Filtrage de la maquette en cours...
                  </p>
                ) : objectResults ? (
                  <div className="space-y-3 rounded-3xl border border-black/10 bg-slate-50/80 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm font-medium text-slate-950">
                        {objectResults.total} objet
                        {objectResults.total > 1 ? "s" : ""} correspondent aux
                        filtres.
                      </p>
                      {objectResults.total > objectResults.items.length ? (
                        <p className="text-xs text-muted">
                          Aperçu limité aux {objectResults.items.length}{" "}
                          premiers résultats.
                        </p>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      {objectResults.items
                        .slice(0, 8)
                        .map((item: ProjectObjectListItem) => (
                          <div
                            key={`${item.projectFileId ?? "global"}-${item.objectId}`}
                            className="rounded-2xl border border-black/8 bg-white px-3 py-2"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="text-sm font-medium text-slate-950">
                                  {item.name ?? item.objectId}
                                </p>
                                <p className="mt-1 text-xs leading-5 text-muted">
                                  {item.type ?? "Type inconnu"}
                                  {item.storeyName
                                    ? ` · ${item.storeyName}`
                                    : ""}
                                </p>
                              </div>
                              {viewMode === "overview" && item.fileName ? (
                                <span className="rounded-full border border-black/10 bg-slate-50 px-2.5 py-1 text-[0.66rem] uppercase tracking-[0.2em] text-muted">
                                  {item.fileName}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <article className="rounded-3xl border border-black/10 bg-white/82 p-4">
                <p className="font-mono text-[0.7rem] uppercase tracking-[0.22em] text-muted">
                  Source active
                </p>
                <p className="mt-3 text-lg font-semibold text-slate-950">
                  {sourceDescriptor?.label ?? "Aucun modèle"}
                </p>
                <p className="mt-1 text-sm leading-6 text-muted">
                  {sourceDescriptor?.detail ??
                    "Chargez un fichier local pour créer un projet, ou une ressource distante pour tester le viewer."}
                </p>
              </article>
              <article className="rounded-3xl border border-black/10 bg-white/82 p-4">
                <p className="font-mono text-[0.7rem] uppercase tracking-[0.22em] text-muted">
                  État du viewer
                </p>
                <p className="mt-3 text-lg font-semibold text-slate-950">
                  {status}
                </p>
                <p className="mt-1 text-sm leading-6 text-muted">
                  {activeProjectId
                    ? viewMode === "overview"
                      ? "Le projet est affiché dans sa vue d'ensemble, avec pilotage de visibilité par fichier."
                      : "Le viewer isole le fichier actif et restaure ses filtres propres."
                    : "Actions utiles: glisser-déposer, recentrer, vider la scène."}
                </p>
              </article>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-black/10 bg-white/70 px-4 py-3">
              <div>
                <p className="font-mono text-[0.72rem] uppercase tracking-[0.22em] text-muted">
                  Contrôles scène
                </p>
                <p className="mt-1 text-sm text-slate-900">
                  Orbite souris, molette pour zoomer, clic pour inspecter.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  disabled={!viewerReady || isLoading || isPersistingProject}
                  onClick={focusCurrentModel}
                >
                  Recentrer
                </button>
                <button
                  type="button"
                  className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  disabled={
                    !viewerReady ||
                    isLoading ||
                    isPersistingProject ||
                    !sourceDescriptor
                  }
                  onClick={clearScene}
                >
                  Vider la scène
                </button>
              </div>
            </div>

            <div
              className={`group relative min-h-[62vh] overflow-hidden rounded-[1.75rem] border bg-slate-950 shadow-[0_24px_70px_rgba(2,8,23,0.28)] transition-all lg:min-h-[72vh] 2xl:min-h-[78vh] ${
                isDragging
                  ? "border-accent shadow-[0_0_0_10px_rgba(0,109,119,0.12)]"
                  : "border-slate-900/80"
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
                  event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                ) {
                  return;
                }

                setIsDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);

                const files = Array.from(event.dataTransfer.files ?? []);

                if (files.length === 0) {
                  return;
                }

                void handleLocalFiles(files);
              }}
            >
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.06),transparent_25%),radial-gradient(circle_at_bottom,rgba(0,109,119,0.18),transparent_32%)]" />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 h-full w-full"
              />

              <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between px-4 py-4">
                <div className="rounded-full border border-white/12 bg-white/10 px-3 py-1 font-mono text-[0.68rem] uppercase tracking-[0.22em] text-white/82 backdrop-blur">
                  xeokit canvas
                </div>
                <div className="rounded-full border border-white/12 bg-white/10 px-3 py-1 font-mono text-[0.68rem] uppercase tracking-[0.22em] text-white/82 backdrop-blur">
                  {isLoading
                    ? "loading"
                    : sourceDescriptor
                      ? viewMode === "per-file"
                        ? "single file focus"
                        : "overview"
                      : "standby"}
                </div>
              </div>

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
                      chaque XKT séparément pour permettre une vue
                      d&apos;ensemble et une vue isolée par fichier.
                    </p>
                  </div>
                </div>
              ) : null}

              {isLoading ? (
                <div className="pointer-events-none absolute inset-0 flex items-end justify-start p-4">
                  <div className="rounded-2xl border border-white/12 bg-slate-950/78 px-4 py-3 text-sm text-white/80 backdrop-blur">
                    {status}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-3xl border border-black/10 bg-white/80 p-4">
              {error ? (
                <p className="text-sm leading-6 text-[#8f2d16]">
                  Erreur: {error}
                </p>
              ) : (
                <p className="text-sm leading-6 text-muted">
                  Conseil: pour un projet local multi-XKT, chargez tous les
                  fichiers ensemble afin de conserver une vue d&apos;ensemble
                  cohérente et une navigation séparée par fichier.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
