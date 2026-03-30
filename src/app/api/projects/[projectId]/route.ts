import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStoredFileUrl, removeProjectFiles } from "@/lib/project-storage";

export const runtime = "nodejs";

function serializeProject(project: {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
  files: Array<{
    id: string;
    fileName: string;
    size: number;
    mediaType: string;
    checksum: string;
    sortOrder: number;
    _count: {
      objects: number;
    };
  }>;
  importJobs: Array<{
    status: "UPLOADED" | "INDEXING" | "READY" | "FAILED";
    message: string | null;
    objectCount: number;
  }>;
}) {
  const latestImport = project.importJobs[0] ?? {
    status: "UPLOADED" as const,
    message: null,
    objectCount: 0,
  };
  const totalSize = project.files.reduce((sum, file) => sum + file.size, 0);

  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    fileCount: project.files.length,
    totalSize,
    objectCount: latestImport.objectCount,
    latestImportStatus: latestImport.status,
    latestImportMessage: latestImport.message,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    files: project.files.map((file) => ({
      id: file.id,
      fileName: file.fileName,
      size: file.size,
      mediaType: file.mediaType,
      checksum: file.checksum,
      sortOrder: file.sortOrder,
      objectCount: file._count.objects,
      url: getStoredFileUrl(project.id, file.id),
    })),
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;

  const project = await prisma.project.findUnique({
    where: {
      id: projectId,
    },
    include: {
      files: {
        orderBy: {
          sortOrder: "asc",
        },
        select: {
          id: true,
          fileName: true,
          size: true,
          mediaType: true,
          checksum: true,
          sortOrder: true,
          _count: {
            select: {
              objects: true,
            },
          },
        },
      },
      importJobs: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
        select: {
          status: true,
          message: true,
          objectCount: true,
        },
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
  }

  return NextResponse.json({ project: serializeProject(project) });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;

  const project = await prisma.project.findUnique({
    where: {
      id: projectId,
    },
    select: {
      id: true,
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
  }

  await removeProjectFiles(projectId);
  await prisma.project.delete({
    where: {
      id: projectId,
    },
  });

  return new NextResponse(null, { status: 204 });
}
