import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { isAdminAuthorized } from "@/lib/session";
import {
  classifyBlobConfigError,
  getPrivateBlobToken,
  isAllowedVercelBlobUrl,
  isPrivateVercelBlobUrl,
  verifySignedBlobToken,
} from "@/lib/private-blob";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const rawUrl = request.nextUrl.searchParams.get("url");

  let targetUrl: string | null = null;

  if (token) {
    const verified = verifySignedBlobToken(token);
    if (!verified) {
      return NextResponse.json({ error: "Invalid or expired file token." }, { status: 403 });
    }
    targetUrl = verified.url;
  } else if (rawUrl) {
    if (!(await isAdminAuthorized())) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (!isAllowedVercelBlobUrl(rawUrl)) {
      return NextResponse.json({ error: "Invalid file URL." }, { status: 400 });
    }
    targetUrl = rawUrl;
  } else {
    return NextResponse.json({ error: "Missing file reference." }, { status: 400 });
  }

  try {
    const isPrivate = isPrivateVercelBlobUrl(targetUrl);

    if (!isPrivate) {
      // Legacy public blobs (*.public.blob.vercel-storage.com): fetch directly
      // so token mismatches or SDK get() restrictions never break existing files.
      const res = await fetch(targetUrl, { cache: "no-store" });
      if (!res.ok || !res.body) {
        console.error("PUBLIC_BLOB_FETCH_FAILED", {
          status: res.status,
          statusText: res.statusText,
          host: new URL(targetUrl).hostname,
        });
        return NextResponse.json(
          { error: res.status === 404 ? "File not found." : "Could not retrieve file." },
          { status: res.status === 404 ? 404 : 502 }
        );
      }
      const contentType = res.headers.get("content-type") || "application/octet-stream";
      return new NextResponse(res.body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const blobToken = getPrivateBlobToken();
    const result = await get(targetUrl, {
      access: "private",
      useCache: false,
      token: blobToken,
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }

    const contentType = result.blob.contentType || "application/octet-stream";
    return new NextResponse(result.stream, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const configError = classifyBlobConfigError(error);
    const detail = error instanceof Error ? error.message : String(error);
    console.error("CREDENTIAL_BLOB_FETCH_FAILED", {
      configError,
      detail,
      host: (() => {
        try {
          return new URL(targetUrl).hostname;
        } catch {
          return "invalid";
        }
      })(),
    });
    if (configError === "PRIVATE_BLOB_NOT_CONFIGURED") {
      return NextResponse.json({ error: "private blob store not configured" }, { status: 503 });
    }
    if (configError === "PUBLIC_BLOB_NOT_CONFIGURED") {
      return NextResponse.json({ error: "public blob store not configured" }, { status: 503 });
    }
    return NextResponse.json({ error: "Could not retrieve file." }, { status: 500 });
  }
}
