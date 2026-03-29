"use client";

import dynamic from "next/dynamic";
import { XKTViewerShell } from "@/components/xkt-viewer-app";

const XKTViewerApp = dynamic(() => import("@/components/xkt-viewer-app"), {
  ssr: false,
  loading: () => <XKTViewerShell />,
});

export default function XKTViewerEntry() {
  return <XKTViewerApp />;
}
