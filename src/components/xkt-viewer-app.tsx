"use client";

import type {
  ProjectDetail,
  ProjectFacetsResponse,
  ProjectObjectsResponse,
  ProjectSummary,
} from "@/lib/projects/contracts";
import type {
  XKTLoaderPlugin,
  LoadXKTModel,
  LoadedXKTModel,
} from "@xeokit/xeokit-sdk/src/plugins/XKTLoaderPlugin/XKTLoaderPlugin.js";
import type {
  MetaObjectNode,
  Viewer,
} from "@xeokit/xeokit-sdk/src/viewer/Viewer.js";
import {
  useCallback,
  startTransition,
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

type LocalManifest = NonNullable<LoadXKTModel["manifest"]>;

type LocalXKTEntry = {
  key: string;
  file: File;
  buffer: ArrayBuffer;
};

const EMPTY_FACETS: ProjectFacetsResponse = {
  totalObjects: 0,
  storeys: [],
  types: [],
};

function formatBytes(size: number) {
  if (size < 1024) {
    return `${size} o`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} Ko`;
  }

  return `${(size / (1024 * 1024)).toFixed(2)} Mo`;
}

function summarizeFileNames(files: File[]) {
  if (files.length <= 3) {
    return files.map((file) => file.name).join(", ");
  }

  return `${files
    .slice(0, 3)
    .map((file) => file.name)
    .join(", ")}, ...`;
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

function describeProject(project: Pick<ProjectSummary, "fileCount" | "totalSize" | "objectCount">) {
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

function extractIndexedObjects(metaObjects: Record<string, MetaObjectNode | undefined>) {
  return Object.values(metaObjects)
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
                  maquettes XKT, les indexer en backend et préparer le filtrage
                  par objet, niveau et catégorie.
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
                    multi-XKT locaux seront assemblés automatiquement.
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
  const currentModelRef = useRef<LoadedModelInstance | null>(null);
  const localXKTStoreRef = useRef<Map<string, ArrayBuffer>>(new Map());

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
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isPersistingProject, setIsPersistingProject] = useState(false);
  const [facets, setFacets] = useState<ProjectFacetsResponse>(EMPTY_FACETS);
  const [filtersLoading, setFiltersLoading] = useState(false);
  const [objectResults, setObjectResults] =
    useState<ProjectObjectsResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStorey, setSelectedStorey] = useState("");
  const [selectedType, setSelectedType] = useState("");
  const [propertyKey, setPropertyKey] = useState("");
  const [propertyValue, setPropertyValue] = useState("");

  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredPropertyValue = useDeferredValue(propertyValue);
  const hasActiveProjectFilters = Boolean(
    deferredSearchQuery.trim() ||
      selectedStorey ||
      selectedType ||
      propertyKey.trim() ||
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

  function clearProjectFilters() {
    setSearchQuery("");
    setSelectedStorey("");
    setSelectedType("");
    setPropertyKey("");
    setPropertyValue("");
  }

  function resetProjectContext() {
    setActiveProjectId(null);
    setFacets(EMPTY_FACETS);
    setObjectResults(null);
    clearProjectFilters();
  }

  async function fetchProjectDetail(projectId: string) {
    const response = await fetch(`/api/projects/${projectId}`, {
      cache: "no-store",
    });
    const payload = await parseJsonResponse<{ project: ProjectDetail } & ApiError>(
      response,
    );

    if (!response.ok || !payload?.project) {
      throw new Error(payload?.error ?? "Impossible de charger ce projet.");
    }

    return payload.project;
  }

  async function fetchProjectFacets(projectId: string) {
    const response = await fetch(`/api/projects/${projectId}/facets`, {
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

    setFacets({
      totalObjects: payload.totalObjects,
      storeys: payload.storeys,
      types: payload.types,
    });
  }

  function resetLocalXKTStore() {
    localXKTStoreRef.current.clear();
  }

  function destroyCurrentModel() {
    const viewer = viewerRef.current;
    const currentModel = currentModelRef.current;

    if (!viewer || !currentModel) {
      currentModelRef.current = null;
      return;
    }

    const modelId = String(currentModel.id);
    currentModel.destroy();
    viewer.metaScene.metaModels[modelId]?.destroy();
    currentModelRef.current = null;
  }

  async function syncCurrentProjectIndex(project: ProjectDetail, force = false) {
    if (!force && project.latestImportStatus === "READY" && project.objectCount > 0) {
      return;
    }

    const viewer = viewerRef.current;

    if (!viewer) {
      throw new Error("Le viewer n'est pas prêt pour indexer ce projet.");
    }

    const objects = extractIndexedObjects(viewer.metaScene.metaObjects ?? {});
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

  async function persistProjectFromLocalFiles(files: File[]) {
    const sortedFiles = sortFilesByName(files);
    const inferredProjectName = inferProjectName(sortedFiles, projectName);

    setIsPersistingProject(true);
    setProjectsError(null);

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
      const payload = await parseJsonResponse<{ project: ProjectDetail } & ApiError>(
        response,
      );

      if (!response.ok || !payload?.project) {
        throw new Error(payload?.error ?? "Impossible d'enregistrer ce projet.");
      }

      const project = payload.project;

      startTransition(() => {
        setProjectName("");
        setSelectedProjectId(project.id);
      });

      setActiveProjectId(project.id);
      setSourceDescriptor({
        label: project.name,
        detail: describeProject(project),
      });

      await syncCurrentProjectIndex(project, true);
      await Promise.all([
        fetchProjectFacets(project.id),
        fetchProjects(project.id),
      ]);
    } finally {
      setIsPersistingProject(false);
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
    const key = String(resource);
    const localBuffer = localXKTStoreRef.current.get(key);

    if (localBuffer) {
      return localBuffer.slice(0);
    }

    const response = await fetch(key);

    if (!response.ok) {
      throw new Error(`Impossible de charger ${resource}.`);
    }

    return response.arrayBuffer();
  }

  async function buildLocalManifestProject(files: File[]) {
    const sortedFiles = sortFilesByName(files);
    const entries: LocalXKTEntry[] = await Promise.all(
      sortedFiles.map(async (file, index) => ({
        key: `local-part-${index}-${file.name}`,
        file,
        buffer: await file.arrayBuffer(),
      })),
    );

    resetLocalXKTStore();

    for (const entry of entries) {
      localXKTStoreRef.current.set(entry.key, entry.buffer);
    }

    const totalSize = entries.reduce((sum, entry) => sum + entry.file.size, 0);

    return {
      manifest: {
        xktFiles: entries.map((entry) => entry.key),
      } satisfies LocalManifest,
      descriptor: {
        label: `Projet local (${entries.length} fichiers)`,
        detail: `${entries.length} fichiers · ${formatBytes(totalSize)} · ${summarizeFileNames(
          entries.map((entry) => entry.file),
        )}`,
      } satisfies SourceDescriptor,
    };
  }

  async function loadModel(params: LoadXKTModel, descriptor: SourceDescriptor) {
    const viewer = viewerRef.current;
    const loader = loaderRef.current;

    if (!viewer || !loader) {
      throw new Error("Le viewer n'est pas encore prêt.");
    }

    destroyCurrentModel();
    setSourceDescriptor(null);
    setError(null);
    setIsLoading(true);
    setStatus(`Chargement de ${descriptor.label}...`);

    await new Promise<void>((resolve, reject) => {
      try {
        const model = loader.load({
          edges: true,
          reuseGeometries: true,
          ...params,
          id: params.id ?? `model-${Date.now()}`,
        });

        currentModelRef.current = model;

        model.on("loaded", () => {
          viewer.cameraFlight.flyTo(model, () => {
            setSourceDescriptor(descriptor);
            setIsLoading(false);
            setStatus(`${descriptor.label} chargé.`);
            resolve();
          });
        });

        model.on("error", (message: unknown) => {
          currentModelRef.current = null;
          setIsLoading(false);
          const errorMessage =
            typeof message === "string"
              ? message
              : "Impossible de charger ce modèle XKT.";
          setError(errorMessage);
          setStatus("Le chargement a échoué.");
          reject(new Error(errorMessage));
        });
      } catch (caughtError) {
        const errorMessage =
          caughtError instanceof Error
            ? caughtError.message
            : "Erreur inconnue pendant le chargement.";
        setIsLoading(false);
        setError(errorMessage);
        setStatus("Le chargement a échoué.");
        reject(new Error(errorMessage));
      }
    });
  }

  async function handleLocalFiles(files: File[]) {
    const xktFiles = files.filter((file) =>
      file.name.toLowerCase().endsWith(".xkt"),
    );

    if (xktFiles.length === 0) {
      setError("Sélectionne au moins un fichier avec l'extension .xkt.");
      return;
    }

    resetProjectContext();

    try {
      if (xktFiles.length === 1) {
        resetLocalXKTStore();

        await loadModel(
          {
            xkt: await xktFiles[0].arrayBuffer(),
          },
          {
            label: xktFiles[0].name,
            detail: `Fichier local · ${formatBytes(xktFiles[0].size)}`,
          },
        );
      } else {
        const { manifest, descriptor } = await buildLocalManifestProject(xktFiles);
        await loadModel(
          {
            manifest,
          },
          descriptor,
        );
      }

      await persistProjectFromLocalFiles(xktFiles);
    } catch {
      return;
    }
  }

  async function handleRemoteSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetLocalXKTStore();
    resetProjectContext();

    const trimmedUrl = remoteUrl.trim();

    if (!trimmedUrl) {
      setError("Renseigne une URL .xkt ou un manifest .json.");
      return;
    }

    const isManifest = trimmedUrl.toLowerCase().endsWith(".json");

    try {
      await loadModel(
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

    viewer.cameraFlight.flyTo(currentModelRef.current ?? viewer.scene);
  }

  function clearScene() {
    destroyCurrentModel();
    resetProjectContext();
    setSourceDescriptor(null);
    setError(null);
    setStatus("Scène vidée. Chargez un nouveau fichier .xkt.");
  }

  async function openStoredProject(projectId: string) {
    resetLocalXKTStore();
    resetProjectContext();
    setProjectsError(null);
    setError(null);

    try {
      const project = await fetchProjectDetail(projectId);
      const modelParams: LoadXKTModel =
        project.files.length === 1
          ? {
              src: project.files[0].url,
            }
          : {
              manifest: {
                xktFiles: project.files.map((file) => file.url),
              },
            };

      await loadModel(modelParams, {
        label: project.name,
        detail: describeProject(project),
      });

      setActiveProjectId(project.id);
      await syncCurrentProjectIndex(project);
      await Promise.all([
        fetchProjectFacets(project.id),
        fetchProjects(project.id),
      ]);
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "Impossible d'ouvrir ce projet.";
      setProjectsError(message);
      setError(message);
    }
  }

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
      setStatus("Viewer prêt. Déposez un fichier .xkt ou chargez une URL.");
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
      destroyCurrentModel();
      resetLocalXKTStore();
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
    const viewer = viewerRef.current;

    if (!viewer || !activeProjectId || isLoading) {
      return;
    }

    if (!hasActiveProjectFilters) {
      viewer.scene.setObjectsVisible(viewer.scene.objectIds, true);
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
        if (selectedStorey) {
          params.set("storey", selectedStorey);
        }
        if (selectedType) {
          params.set("type", selectedType);
        }
        if (propertyKey.trim()) {
          params.set("propertyKey", propertyKey.trim());
        }
        if (deferredPropertyValue.trim()) {
          params.set("propertyValue", deferredPropertyValue.trim());
        }

        const response = await fetch(
          `/api/projects/${activeProjectId}/objects?${params.toString()}`,
          { cache: "no-store" },
        );
        const payload = await parseJsonResponse<ProjectObjectsResponse & ApiError>(
          response,
        );

        if (!response.ok || !payload) {
          throw new Error(
            payload?.error ?? "Impossible d'appliquer les filtres sur le projet.",
          );
        }

        if (cancelled) {
          return;
        }

        const activeViewer = viewerRef.current;

        if (!activeViewer || cancelled) {
          return;
        }

        activeViewer.scene.setObjectsVisible(activeViewer.scene.objectIds, false);
        if (payload.matchedObjectIds.length > 0) {
          activeViewer.scene.setObjectsVisible(payload.matchedObjectIds, true);
        }

        setObjectResults({
          total: payload.total,
          matchedObjectIds: payload.matchedObjectIds,
          items: payload.items,
        });
      } catch (caughtError) {
        if (cancelled) {
          return;
        }

        setError(
          caughtError instanceof Error
            ? caughtError.message
            : "Impossible d'appliquer les filtres sur le projet.",
        );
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
    activeProjectId,
    deferredPropertyValue,
    deferredSearchQuery,
    hasActiveProjectFilters,
    isLoading,
    propertyKey,
    selectedStorey,
    selectedType,
  ]);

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
                  modèles locaux, charger une URL distante et recentrer la scène
                  en un clic.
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
                    Fichier local `.xkt`, lot local de plusieurs `.xkt`, URL
                    directe ou manifest distant. Les imports locaux créent un
                    projet backend réutilisable.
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
                    resetLocalXKTStore();
                    resetProjectContext();
                    setRemoteUrl(DEMO_MANIFEST_URL);
                    void loadModel(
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
                  Les imports locaux créent un projet indexé; pour un lot
                  découpé, sélectionne tous les fichiers `.xkt` en une seule
                  fois.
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
                    Rouvre une maquette persistée et réapplique ses filtres.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-slate-50 px-3 py-1 font-mono text-xs text-muted">
                  {projects.length} projet{projects.length > 1 ? "s" : ""}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {projectsLoading ? (
                  <p className="text-sm text-muted">Chargement des projets...</p>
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
                    Filtrer la maquette
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Filtres backend sur le projet actif: objet, niveau, type et
                    propriété métier.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  {activeProjectId ? "backend linked" : "inactive"}
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Nom ou identifiant objet"
                  disabled={!activeProjectId || isLoading}
                  className="min-h-11 w-full rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                />

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <select
                    value={selectedStorey}
                    onChange={(event) => setSelectedStorey(event.target.value)}
                    disabled={!activeProjectId || isLoading}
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
                    value={selectedType}
                    onChange={(event) => setSelectedType(event.target.value)}
                    disabled={!activeProjectId || isLoading}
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
                    value={propertyKey}
                    onChange={(event) => setPropertyKey(event.target.value)}
                    placeholder="Propriété, ex. external.FireRating"
                    disabled={!activeProjectId || isLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    value={propertyValue}
                    onChange={(event) => setPropertyValue(event.target.value)}
                    placeholder="Valeur recherchée"
                    disabled={!activeProjectId || isLoading}
                    className="min-h-11 rounded-2xl border border-black/10 bg-white px-4 text-sm outline-none placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:bg-slate-50"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs leading-6 text-muted">
                    {activeProjectId
                      ? `${facets.totalObjects} objets actuellement indexés pour ce projet.`
                      : "Chargez un projet persistant pour activer les filtres backend."}
                  </p>
                  <button
                    type="button"
                    className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                    disabled={!activeProjectId || !hasActiveProjectFilters}
                    onClick={clearProjectFilters}
                  >
                    Réinitialiser les filtres
                  </button>
                </div>

                {filtersLoading ? (
                  <p className="text-sm text-muted">Filtrage de la maquette en cours...</p>
                ) : objectResults ? (
                  <div className="space-y-3 rounded-3xl border border-black/10 bg-slate-50/80 p-4">
                    <p className="text-sm font-medium text-slate-950">
                      {objectResults.total} objet
                      {objectResults.total > 1 ? "s" : ""} correspondent aux
                      filtres.
                    </p>
                    <div className="space-y-2">
                      {objectResults.items.slice(0, 6).map((item) => (
                        <div
                          key={item.objectId}
                          className="rounded-2xl border border-black/8 bg-white px-3 py-2"
                        >
                          <p className="text-sm font-medium text-slate-950">
                            {item.name ?? item.objectId}
                          </p>
                          <p className="mt-1 text-xs leading-5 text-muted">
                            {item.type ?? "Type inconnu"}
                            {item.storeyName ? ` · ${item.storeyName}` : ""}
                          </p>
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
                  Actions utiles: glisser-déposer, recentrer, vider la scène.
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
                      ? "model loaded"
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
                      L&apos;import crée un projet persistant côté backend, puis
                      indexe les métadonnées détectées pour préparer le
                      filtrage par objet, niveau et type IFC.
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
                  Conseil: pour un projet local multi-XKT, le chargement est
                  d&apos;abord assemblé côté client puis persistant côté backend.
                  Les URLs distantes restent utiles pour tester le viewer mais
                  ne créent pas encore de projet indexé.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
