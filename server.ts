import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

const ASSETS_IMAGE_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;
const BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;
const MAX_IMAGE_BASE64_CHARS = 12_000_000; // ~9 MB decoded
const MAX_QUESTION_LEN = 1000;
const MAX_CUSTOM_PROMPT_LEN = 500;
const MAX_NODES = 40;
const MAX_EDGES = 80;

// Cached singleton Gemini client & read-only image byte cache
let cachedClient: GoogleGenAI | null = null;
const scenarioImageCache = new Map<string, { data: string; mimeType: string }>();

// Lightweight sliding-window rate limiter per client IP for AI endpoints
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const rateBuckets = new Map<string, number[]>();

function apiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowStart = now - RATE_WINDOW_MS;
  const recent = (rateBuckets.get(ip) || []).filter((ts) => ts > windowStart);

  if (recent.length >= RATE_MAX_REQUESTS) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({
      error: 'Too many AI analysis requests. Please wait a minute and try again.',
    });
    return;
  }

  recent.push(now);
  rateBuckets.set(ip, recent);

  if (rateBuckets.size > 500) {
    for (const [key, timestamps] of rateBuckets.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, active);
    }
  }

  next();
}

// Standard security headers (iframe-compatible)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

function getGeminiClient(): GoogleGenAI {
  if (cachedClient) return cachedClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new HttpError(
      503,
      'AI service is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedClient;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function normalizeHttpStatus(err: unknown): number {
  if (err instanceof HttpError) return err.status;
  if (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
  ) {
    const code = (err as { status: number }).status;
    if (Number.isInteger(code) && code >= 400 && code <= 599) return code;
  }
  return 500;
}

function resolveScenarioImageBytes(
  imageBase64?: unknown,
  mimeType?: unknown,
  scenarioImagePath?: unknown
): { data: string; mimeType: string } | null {
  if (typeof imageBase64 === 'string' && imageBase64.trim().length > 0) {
    const cleanBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1] ?? ''
      : imageBase64;
    if (cleanBase64.length > MAX_IMAGE_BASE64_CHARS) {
      throw new HttpError(413, 'Uploaded image exceeds the 8 MB limit.');
    }
    if (!BASE64_RE.test(cleanBase64)) {
      throw new HttpError(400, 'Invalid base64 image encoding.');
    }
    const safeMime =
      typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType)
        ? mimeType
        : null;
    if (!safeMime) {
      throw new HttpError(
        400,
        'Unsupported image type. Please upload PNG, JPEG, or WebP.'
      );
    }
    return {
      data: cleanBase64.replace(/\s+/g, ''),
      mimeType: safeMime,
    };
  }

  if (
    typeof scenarioImagePath === 'string' &&
    scenarioImagePath.startsWith('/src/assets/images/')
  ) {
    if (scenarioImagePath.includes('..') || scenarioImagePath.includes('\\')) {
      throw new HttpError(400, 'Invalid scenario image path.');
    }
    const filename = path.basename(scenarioImagePath);
    if (!SAFE_FILENAME_RE.test(filename)) {
      throw new HttpError(400, 'Invalid scenario image path.');
    }

    const cached = scenarioImageCache.get(filename);
    if (cached) return cached;

    const fullPath = path.resolve(ASSETS_IMAGE_DIR, filename);
    if (!fullPath.startsWith(ASSETS_IMAGE_DIR + path.sep)) {
      throw new HttpError(400, 'Invalid scenario image path.');
    }
    if (fs.existsSync(fullPath)) {
      const buf = fs.readFileSync(fullPath);
      const entry = {
        data: buf.toString('base64'),
        mimeType: filename.endsWith('.png')
          ? 'image/png'
          : filename.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg',
      };
      scenarioImageCache.set(filename, entry);
      return entry;
    }
  }

  return null;
}

function clampString(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

function sanitizeTelemetry(raw: unknown): Record<string, number> {
  const src =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const num = (k: string, def: number) =>
    typeof src[k] === 'number' && Number.isFinite(src[k] as number)
      ? (src[k] as number)
      : def;
  return {
    gnssLat: num('gnssLat', 13.0138),
    gnssLon: num('gnssLon', 80.2225),
    altitudeM: num('altitudeM', 145),
    pitchDeg: num('pitchDeg', 42),
    yawDeg: num('yawDeg', 25),
    focalLengthMm: num('focalLengthMm', 24),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/agents/analyze', apiRateLimiter, async (req, res) => {
  try {
    const body =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};

    const scenarioName = clampString(
      body.scenarioName,
      'Custom Aerial Reconnaissance',
      120
    );
    const disasterType = clampString(
      body.disasterType,
      'Multimodal Disaster Survey',
      120
    );
    const customPrompt =
      typeof body.customPrompt === 'string' && body.customPrompt.trim().length > 0
        ? body.customPrompt.trim().slice(0, MAX_CUSTOM_PROMPT_LEN)
        : '';

    const telemetry = sanitizeTelemetry(body.telemetry);
    const imagePayload = resolveScenarioImageBytes(
      body.imageBase64,
      body.mimeType,
      body.scenarioImagePath
    );

    const nodes = Array.isArray(body.nodes) ? body.nodes.slice(0, MAX_NODES) : [];
    const edges = Array.isArray(body.edges) ? body.edges.slice(0, MAX_EDGES) : [];

    const nodeSummary = nodes
      .map((n: Record<string, unknown>) =>
        `${clampString(n?.id, 'N', 32)} (${clampString(n?.name, 'Node', 64)}, kind=${clampString(n?.kind, 'intersection', 24)})`
      )
      .join('; ');

    const edgeSummary = edges
      .map((e: Record<string, unknown>) =>
        `${clampString(e?.id, 'E', 32)}: ${clampString(e?.name, 'Road', 64)} [${clampString(e?.from, 'A', 32)} <-> ${clampString(e?.to, 'B', 32)}] ${Number(e?.lengthM) || 0}m status=${clampString(e?.status, 'open', 16)}`
      )
      .join('; ');

    const ai = getGeminiClient();

    const systemInstruction = `You are the resQnow Multi-Agent Disaster Assessment & Response Orchestrator supporting ISRO Disaster Management Support Programme workflows.
Analyze the provided aerial UAV or satellite disaster image together with GNSS/IMU camera telemetry and geospatial road graph context.
Coordinate 5 specialized AI agents:
1. Vision & Sensor Agent (id: "vision"): Detect real objects visible in the image (Person, Stranded Vehicle, Damaged Building, Collapsed Structure, Flooded Road, Blocked Bridge, Rescue Boat, Medical Facility, Debris Obstruction) with accurate normalized bounding boxes [ymin, xmin, ymax, xmax] in 0..1 range.
2. Damage Assessment Agent (id: "damage"): Grade structural and infrastructure severity (Critical, Severe, Moderate, Intact).
3. Georeferencing & Spatial Agent (id: "spatial"): Reason about camera pitch/altitude georeferencing (<10m target) and road accessibility across the provided nodes and edges.
4. Priority Triage Agent (id: "priority"): Rank high-risk sectors by trapped population, collapse severity, and isolation.
5. Response & Resource Planner Agent (id: "response"): Recommend concrete emergency unit deployments using accessible routes (avoiding blocked or submerged road edges unless using Water or Air transport).

Keep findings factual, crisp, and directly grounded in the visual evidence and supplied network graph.`;

    const promptText = `Mission Context:
- Scenario: ${scenarioName}
- Disaster Type: ${disasterType}
- UAV GNSS & Camera Intrinsics: Lat=${telemetry.gnssLat}, Lon=${telemetry.gnssLon}, Alt=${telemetry.altitudeM}m, Pitch=${telemetry.pitchDeg}deg, Yaw=${telemetry.yawDeg}deg, Focal=${telemetry.focalLengthMm}mm
- Network Nodes: ${nodeSummary || 'Standard field nodes'}
- Road Edges: ${edgeSummary || 'Standard local corridors'}
${customPrompt ? `- Commander Focus Note: ${customPrompt}` : ''}

Inspect the image carefully and return structured detections, 5 agent step outputs, priority sectors, resource deployments, and an executive brief.`;

    const parts: Array<
      | { inlineData: { mimeType: string; data: string } }
      | { text: string }
    > = [];

    if (imagePayload) {
      parts.push({
        inlineData: {
          mimeType: imagePayload.mimeType,
          data: imagePayload.data,
        },
      });
    }
    parts.push({ text: promptText });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveBrief: { type: Type.STRING },
            detections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  objectClass: {
                    type: Type.STRING,
                    description:
                      'One of: Person, Stranded Vehicle, Damaged Building, Collapsed Structure, Flooded Road, Blocked Bridge, Rescue Boat, Medical Facility, Debris Obstruction',
                  },
                  damageLevel: {
                    type: Type.STRING,
                    description: 'One of: Critical, Severe, Moderate, Intact',
                  },
                  confidence: { type: Type.NUMBER },
                  bboxNorm: {
                    type: Type.OBJECT,
                    properties: {
                      ymin: { type: Type.NUMBER },
                      xmin: { type: Type.NUMBER },
                      ymax: { type: Type.NUMBER },
                      xmax: { type: Type.NUMBER },
                    },
                    required: ['ymin', 'xmin', 'ymax', 'xmax'],
                  },
                  notes: { type: Type.STRING },
                },
                required: [
                  'objectClass',
                  'damageLevel',
                  'confidence',
                  'bboxNorm',
                  'notes',
                ],
              },
            },
            agentSteps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {
                    type: Type.STRING,
                    description: 'vision, damage, spatial, priority, or response',
                  },
                  agentName: { type: Type.STRING },
                  roleSummary: { type: Type.STRING },
                  confidencePct: { type: Type.NUMBER },
                  findings: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'id',
                  'agentName',
                  'roleSummary',
                  'confidencePct',
                  'findings',
                ],
              },
            },
            prioritySectors: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  urgencyScore: { type: Type.NUMBER },
                  severity: { type: Type.STRING },
                  estimatedAffectedPeople: { type: Type.INTEGER },
                  accessCondition: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  primaryHazards: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'name',
                  'urgencyScore',
                  'severity',
                  'estimatedAffectedPeople',
                  'accessCondition',
                  'rationale',
                  'primaryHazards',
                ],
              },
            },
            resourceRecommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  unitName: { type: Type.STRING },
                  resourceType: { type: Type.STRING },
                  originNodeId: { type: Type.STRING },
                  targetSectorName: { type: Type.STRING },
                  transportMode: {
                    type: Type.STRING,
                    description: 'Road, Water, or Air',
                  },
                  etaMinutes: { type: Type.INTEGER },
                  rationale: { type: Type.STRING },
                },
                required: [
                  'unitName',
                  'resourceType',
                  'originNodeId',
                  'targetSectorName',
                  'transportMode',
                  'etaMinutes',
                  'rationale',
                ],
              },
            },
          },
          required: [
            'executiveBrief',
            'detections',
            'agentSteps',
            'prioritySectors',
            'resourceRecommendations',
          ],
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(jsonText);
    res.json(parsed);
  } catch (err: unknown) {
    const status = normalizeHttpStatus(err);
    console.error('Agent analysis error:', err);
    const publicMessage =
      err instanceof HttpError
        ? err.message
        : status === 429
        ? 'AI rate limit reached. Please try again in a moment.'
        : 'Failed to run multi-agent disaster analysis. Please try again.';
    res.status(status).json({ error: publicMessage });
  }
});

app.post('/api/agents/query', apiRateLimiter, async (req, res) => {
  try {
    const body =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};
    const rawQuestion = body.question;
    if (typeof rawQuestion !== 'string' || rawQuestion.trim().length === 0) {
      return res.status(400).json({ error: 'A question string is required.' });
    }

    const question = rawQuestion.trim().slice(0, MAX_QUESTION_LEN);
    const contextJson = JSON.stringify(body.contextSummary ?? {}, null, 2).slice(
      0,
      20_000
    );

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Operational Mission Context:\n${contextJson}\n\nCommander Question: ${question}`,
      config: {
        systemInstruction:
          'You are the resQnow Spatial Reasoning & Emergency Planning Advisor. Answer concisely and explainably using exact detection IDs, WGS84 coordinates, road segment statuses, georeferencing MPE metrics (against the 10m ISRO benchmark), and deployed response units from the provided mission context. Do not invent coordinates or roads not in context.',
      },
    });

    res.json({ answer: response.text ?? 'No response generated.' });
  } catch (err: unknown) {
    const status = normalizeHttpStatus(err);
    console.error('Agent query error:', err);
    const publicMessage =
      err instanceof HttpError
        ? err.message
        : status === 429
        ? 'AI rate limit reached. Please try again in a moment.'
        : 'Could not reach the AI advisor. Please try again.';
    res.status(status).json({ error: publicMessage });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`resQnow server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
