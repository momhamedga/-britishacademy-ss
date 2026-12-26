import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { isAdminAuthorized } from "@/lib/session";
import {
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
    const blobToken = isPrivate ? getPrivateBlobToken() : process.env.BLOB_READ_WRITE_TOKEN;
    const result = await get(targetUrl, {
      access: isPrivate ? "private" : "public",
      useCache: false,
      ...(blobToken ? { token: blobToken } : {}),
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
    console.error("PRIVATE_BLOB_FETCH_FAILED", error);
    return NextResponse.json({ error: "Could not retrieve file." }, { status: 500 });
  }
}
