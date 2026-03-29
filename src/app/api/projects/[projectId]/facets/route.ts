import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await context.params;

  const [types, storeys, totalObjects] = await Promise.all([
    prisma.projectObject.findMany({
      where: {
        projectId,
        type: {
          not: null,
        },
      },
      distinct: ["type"],
      orderBy: {
        type: "asc",
      },
      select: {
        type: true,
      },
    }),
    prisma.projectObject.findMany({
      where: {
        projectId,
        storeyName: {
          not: null,
        },
      },
      distinct: ["storeyName"],
      orderBy: {
        storeyName: "asc",
      },
      select: {
        storeyName: true,
      },
    }),
    prisma.projectObject.count({
      where: {
        projectId,
      },
    }),
  ]);

  return NextResponse.json({
    totalObjects,
    types: types
      .map((entry) => entry.type)
      .filter((value): value is string => Boolean(value)),
    storeys: storeys
      .map((entry) => entry.storeyName)
      .filter((value): value is string => Boolean(value)),
  });
}
