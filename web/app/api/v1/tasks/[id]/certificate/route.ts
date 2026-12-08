import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { DEMO_MODE } from "@/lib/demo";
import { readWorkCertificate } from "@/lib/server/work-certificate";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const task = !DEMO_MODE && /^[a-zA-Z0-9_-]{1,64}$/.test(id) ? await prisma.task.findUnique({ where: { id } }) : null;
    const certificate = task && await readWorkCertificate(task);
    if (!certificate) return NextResponse.json({ error: "A verified work certificate is unavailable for this record." }, { status: 404 });
    const download = new URL(request.url).searchParams.get("download") === "1";
    return NextResponse.json(certificate, download ? { headers: { "Content-Disposition": `attachment; filename="rubric-work-${id}.json"` } } : undefined);
  } catch {
    return NextResponse.json({ error: "The work certificate could not be checked. Try again shortly." }, { status: 503 });
  }
}
