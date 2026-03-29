"use client";

import type {
  XKTLoaderPlugin,
  LoadXKTModel,
  LoadedXKTModel,
} from "@xeokit/xeokit-sdk/src/plugins/XKTLoaderPlugin/XKTLoaderPlugin.js";
import type { Viewer } from "@xeokit/xeokit-sdk/src/viewer/Viewer.js";
import { useEffect, useRef, useState } from "react";

type ViewerInstance = Viewer;
type LoaderInstance = XKTLoaderPlugin;
type LoadedModelInstance = LoadedXKTModel;

const DEMO_MANIFEST_URL =
  "https://xeokit.github.io/xeokit-sdk/assets/models/xkt/v10/split/Karhumaki-Bridge/model.xkt.manifest.json";

type SourceDescriptor = {
  label: string;
  detail: string;
};

type LocalManifest = NonNullable<LoadXKTModel["manifest"]>;

type LocalXKTEntry = {
  key: string;
  file: File;
  buffer: ArrayBuffer;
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

export default function XKTViewerApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewerRef = useRef<ViewerInstance | null>(null);
  const loaderRef = useRef<LoaderInstance | null>(null);
  const currentModelRef = useRef<LoadedModelInstance | null>(null);
  const localXKTStoreRef = useRef<Map<string, ArrayBuffer>>(new Map());

  const [isMounted, setIsMounted] = useState(false);
  const [viewerReady, setViewerReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState("Initialisation du viewer...");
  const [error, setError] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [sourceDescriptor, setSourceDescriptor] =
    useState<SourceDescriptor | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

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

  async function handleLocalFile(file: File) {
    resetLocalXKTStore();

    if (!file.name.toLowerCase().endsWith(".xkt")) {
      setError("Sélectionne un fichier avec l'extension .xkt.");
      return;
    }

    const xkt = await file.arrayBuffer();

    try {
      await loadModel(
        {
          xkt,
        },
        {
          label: file.name,
          detail: `Fichier local · ${formatBytes(file.size)}`,
        },
      );
    } catch {
      return;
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

    if (xktFiles.length === 1) {
      await handleLocalFile(xktFiles[0]);
      return;
    }

    try {
      const { manifest, descriptor } =
        await buildLocalManifestProject(xktFiles);
      await loadModel(
        {
          manifest,
        },
        descriptor,
      );
    } catch {
      return;
    }
  }

  async function handleRemoteSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetLocalXKTStore();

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
    setSourceDescriptor(null);
    setError(null);
    setStatus("Scène vidée. Chargez un nouveau fichier .xkt.");
  }

  useEffect(() => {
    if (!isMounted) {
      return;
    }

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
  }, [isMounted]);

  if (!isMounted) {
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
                    modèles locaux, charger une URL distante et recentrer la
                    scène en un clic.
                  </p>
                </div>
              </div>

              <div className="rounded-[1.75rem] border border-black/10 bg-surface-strong p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-950">
                      Charger un modèle
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                      Fichier local `.xkt`, URL directe ou manifest distant.
                      Plusieurs fichiers `.xkt` locaux peuvent aussi être
                      assemblés.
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
                      Le rendu interactif démarre après le montage côté client.
                      Les projets multi-XKT locaux seront assemblés
                      automatiquement.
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
                    Charger un modèle
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Fichier local `.xkt`, lot local de plusieurs `.xkt`, URL
                    directe ou manifest distant.
                  </p>
                </div>
                <div className="rounded-full border border-black/10 bg-white px-3 py-1 font-mono text-xs text-muted">
                  {viewerReady ? "viewer ready" : "booting"}
                </div>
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
                  disabled={!viewerReady || isLoading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choisir des fichiers .xkt
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-black/10 bg-white px-5 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 hover:bg-black/2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  disabled={!viewerReady || isLoading}
                  onClick={() => {
                    resetLocalXKTStore();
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
                    disabled={!viewerReady || isLoading || !remoteUrl.trim()}
                  >
                    Charger l&apos;URL
                  </button>
                </div>
                <p className="text-xs leading-6 text-muted">
                  Les chargements distants dépendent du CORS du serveur cible.
                  Pour un projet local découpé, sélectionne tous les fichiers
                  `.xkt` du lot en une seule fois.
                </p>
              </form>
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
                    "Chargez un fichier local ou une ressource distante pour démarrer."}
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
                  disabled={!viewerReady || isLoading}
                  onClick={focusCurrentModel}
                >
                  Recentrer
                </button>
                <button
                  type="button"
                  className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 hover:-translate-y-0.5 hover:border-black/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                  disabled={!viewerReady || isLoading || !sourceDescriptor}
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
                      Vous pouvez aussi cliquer sur le bouton d&apos;import, ou
                      charger un modèle distant via URL ou manifest. Si
                      plusieurs fichiers composent un même projet,
                      l&apos;application les assemble.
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
                  Conseil: pour un modèle distant, vérifiez que le serveur
                  autorise les requêtes cross-origin. Pour un projet local
                  multi-XKT, le chargement se fait via un manifest en mémoire
                  construit dans l&apos;application.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
