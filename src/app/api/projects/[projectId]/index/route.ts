import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  chunkRecords,
  createProjectObjectRecord,
} from "@/lib/project-indexing";
import { projectIndexPayloadSchema } from "@/lib/projects/contracts";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;
  const payload = projectIndexPayloadSchema.parse(await request.json());

  const project = await prisma.project.findUnique({
    where: {
      id: projectId,
    },
    include: {
      files: {
        select: {
          id: true,
        },
      },
      importJobs: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
  });

  if (!project) {
    return NextResponse.json({ error: "Projet introuvable." }, { status: 404 });
  }

  const availableFileIds = new Set(project.files.map((file) => file.id));
  const invalidFileId = payload.objects.find(
    (object) => !availableFileIds.has(object.projectFileId),
  )?.projectFileId;

  if (invalidFileId) {
    return NextResponse.json(
      { error: "Un objet indexé référence un fichier XKT inconnu." },
      { status: 400 },
    );
  }

  const importJob =
    project.importJobs[0] ??
    (await prisma.importJob.create({
      data: {
        projectId,
        status: "UPLOADED",
        message: "Import créé automatiquement avant indexation.",
      },
    }));

  await prisma.importJob.update({
    where: {
      id: importJob.id,
    },
    data: {
      status: "INDEXING",
      message: "Indexation des objets en cours.",
      completedAt: null,
      objectCount: 0,
    },
  });

  const records = payload.objects.map((object) =>
    createProjectObjectRecord(projectId, importJob.id, object),
  );

  await prisma.projectObject.deleteMany({
    where: {
      projectId,
    },
  });

  for (const chunk of chunkRecords(records, 500)) {
    if (chunk.length === 0) {
      continue;
    }

    await prisma.projectObject.createMany({
      data: chunk,
    });
  }

  const message =
    payload.message ??
    (records.length > 0
      ? `${records.length} objets indexés avec succès.`
      : "Aucune métadonnée d'objet détectée dans le projet chargé.");

  await prisma.importJob.update({
    where: {
      id: importJob.id,
    },
    data: {
      status: records.length > 0 ? "READY" : "FAILED",
      objectCount: records.length,
      message,
      completedAt: new Date(),
    },
  });

  return NextResponse.json({
    projectId,
    objectCount: records.length,
    status: records.length > 0 ? "READY" : "FAILED",
    message,
  });
}
