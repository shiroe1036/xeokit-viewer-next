import { ProjectSourceMode } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  buildProjectSlug,
  getStoredFileUrl,
  inferProjectName,
  removeProjectFiles,
  storeProjectFiles,
} from "@/lib/project-storage";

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

function serializeProjectSummary(project: {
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
  };
}

export async function GET() {
  const projects = await prisma.project.findMany({
    orderBy: {
      updatedAt: "desc",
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

  return NextResponse.json({
    projects: projects.map(serializeProjectSummary),
  });
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const rawName = String(formData.get("name") ?? "").trim();
  const files = formData
    .getAll("files")
    .filter((value): value is File => value instanceof File)
    .filter((file) => file.name.toLowerCase().endsWith(".xkt"));

  if (files.length === 0) {
    return NextResponse.json(
      { error: "Ajoute au moins un fichier .xkt pour créer un projet." },
      { status: 400 },
    );
  }

  const projectName =
    rawName || inferProjectName(files.map((file) => file.name));
  const project = await prisma.project.create({
    data: {
      name: projectName,
      slug: buildProjectSlug(projectName),
      sourceMode: ProjectSourceMode.UPLOAD,
    },
  });

  try {
    const storedFiles = await storeProjectFiles(
      project.id,
      await Promise.all(
        files.map(async (file, sortOrder) => ({
          fileName: file.name,
          mediaType: file.type,
          bytes: Buffer.from(await file.arrayBuffer()),
          sortOrder,
          size: file.size,
        })),
      ),
    );

    await prisma.projectFile.createMany({
      data: storedFiles.map((file) => ({
        id: file.id,
        projectId: project.id,
        fileName: file.fileName,
        storageKey: file.storageKey,
        mediaType: file.mediaType,
        size: file.size,
        checksum: file.checksum,
        sortOrder: file.sortOrder,
      })),
    });

    await prisma.importJob.create({
      data: {
        projectId: project.id,
        status: "UPLOADED",
        message: "Fichiers reçus. En attente d'indexation des objets.",
      },
    });

    const createdProject = await prisma.project.findUniqueOrThrow({
      where: {
        id: project.id,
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

    return NextResponse.json(
      {
        project: serializeProject(createdProject),
      },
      { status: 201 },
    );
  } catch (error) {
    await removeProjectFiles(project.id);
    await prisma.project.delete({
      where: {
        id: project.id,
      },
    });

    const message =
      error instanceof Error ? error.message : "Impossible de créer le projet.";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
