// ============================================================================
// TradOS — ML Risk Evaluation Proxy
// POST /api/evaluate-risk-ml
// Forwards to the FastAPI microservice on Railway.
// Falls back to a structured error if the service is unavailable.
// ============================================================================

import type { NextRequest } from "next/server";

const RISK_API_URL = process.env.RISK_API_URL;

export async function POST(req: NextRequest) {
  if (!RISK_API_URL) {
    return Response.json(
      {
        error: "RISK_API_URL not configured",
        fallback: true,
        message: "Using client-side TypeScript inference. Set RISK_API_URL in .env.local to enable production GBDT.",
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();

    const response = await fetch(`${RISK_API_URL}/api/evaluate-risk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return Response.json(
        {
          error: `FastAPI returned ${response.status}`,
          detail: errorText,
          fallback: true,
        },
        { status: response.status }
      );
    }

    const data = await response.json();
    return Response.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[TradOS ML Proxy] Error:", message);

    return Response.json(
      {
        error: "FastAPI service unavailable",
        detail: message,
        fallback: true,
      },
      { status: 503 }
    );
  }
}
