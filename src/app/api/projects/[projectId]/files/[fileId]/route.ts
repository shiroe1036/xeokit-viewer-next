import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readStoredProjectFile } from "@/lib/project-storage";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string; fileId: string }> },
) {
  const { projectId, fileId } = await context.params;

  const projectFile = await prisma.projectFile.findFirst({
    where: {
      id: fileId,
      projectId,
    },
    select: {
      fileName: true,
      mediaType: true,
      size: true,
      storageKey: true,
    },
  });

  if (!projectFile) {
    return NextResponse.json(
      { error: "Fichier introuvable." },
      { status: 404 },
    );
  }

  const fileBuffer = await readStoredProjectFile(projectFile.storageKey);

  return new NextResponse(fileBuffer, {
    headers: {
      "content-type": projectFile.mediaType || "application/octet-stream",
      "content-length": String(projectFile.size),
      "content-disposition": `inline; filename="${projectFile.fileName}"`,
      "cache-control": "no-store",
    },
  });
}
