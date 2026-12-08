import "server-only";

export function fileResponse(
  fileName: string,
  contentType: string,
  body: BodyInit,
  disposition: "attachment" | "inline" = "attachment",
): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
