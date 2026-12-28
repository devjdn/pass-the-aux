export function corsHeaders(allowedOrigin: string) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export function preflight(allowedOrigin: string) {
  return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
}
