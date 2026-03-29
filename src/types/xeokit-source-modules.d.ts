declare module "@xeokit/xeokit-sdk/src/viewer/Viewer.js" {
  export type MetaObjectNode = {
    id: string | number;
    parentId?: string | number;
    parent?: MetaObjectNode | null;
    originalSystemId?: string;
    name?: string;
    type?: string;
    attributes?: Record<string, unknown>;
    external?: unknown;
    children?: MetaObjectNode[] | null;
  };

  export type ViewerConfig = {
    canvasElement?: HTMLCanvasElement;
    transparent?: boolean;
    antialias?: boolean;
    alphaDepthMask?: boolean;
    dtxEnabled?: boolean;
  };

  export class Viewer {
    constructor(config: ViewerConfig);
    camera: {
      eye: number[];
      look: number[];
      up: number[];
    };
    cameraFlight: {
      duration: number;
      flyTo(target: unknown, callback?: () => void): void;
    };
    metaScene: {
      metaModels: Record<string, { destroy(): void } | undefined>;
      metaObjects: Record<string, MetaObjectNode | undefined>;
      getObjectIDsByType(type: string): string[];
      getObjectIDsInSubtree(
        id: string,
        includeTypes?: string[],
        excludeTypes?: string[],
      ): string[];
    };
    scene: {
      objectIds: string[];
      setObjectsVisible(ids: Array<string | number>, visible: boolean): void;
    };
    destroy(): void;
  }
}

declare module "@xeokit/xeokit-sdk/src/plugins/XKTLoaderPlugin/XKTLoaderPlugin.js" {
  import type { Viewer } from "@xeokit/xeokit-sdk/src/viewer/Viewer.js";

  export type LoadXKTModel = {
    id?: string;
    src?: string;
    xkt?: ArrayBuffer;
    manifestSrc?: string;
    manifest?: {
      xktFiles: string[];
      metaModelFiles?: string[];
    };
    edges?: boolean;
    reuseGeometries?: boolean;
  };

  export type LoadedXKTModel = {
    id: string | number;
    destroy(): void;
    on(event: string, callback: (value?: unknown) => void): void;
  };

  export class XKTLoaderPlugin {
    constructor(
      viewer: Viewer,
      config?: {
        reuseGeometries?: boolean;
        dataSource?: {
          getManifest(
            manifestSrc: string | number,
            ok: (json: unknown) => void,
            error: (message: unknown) => void,
          ): void;
          getMetaModel(
            metaModelSrc: string | number,
            ok: (json: unknown) => void,
            error: (message: unknown) => void,
          ): void;
          getXKT(
            src: string | number,
            ok: (buffer: ArrayBuffer) => void,
            error: (message: unknown) => void,
          ): void;
        };
      },
    );
    load(params: LoadXKTModel): LoadedXKTModel;
    destroy(): void;
  }
}
