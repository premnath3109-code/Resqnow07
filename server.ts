import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '15mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in environment secrets. Please set GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveScenarioImageBytes(
  imageBase64?: string,
  mimeType?: string,
  scenarioImagePath?: string
): { data: string; mimeType: string } | null {
  if (imageBase64 && imageBase64.trim().length > 0) {
    const cleanBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;
    return {
      data: cleanBase64,
      mimeType: mimeType || 'image/jpeg',
    };
  }

  if (scenarioImagePath && scenarioImagePath.startsWith('/src/assets/images/')) {
    const filename = path.basename(scenarioImagePath);
    const fullPath = path.resolve(process.cwd(), 'src', 'assets', 'images', filename);
    if (fs.existsSync(fullPath)) {
      const buf = fs.readFileSync(fullPath);
      return {
        data: buf.toString('base64'),
        mimeType: filename.endsWith('.png') ? 'image/png' : 'image/jpeg',
      };
    }
  }
  return null;
}

app.post('/api/agents/analyze', async (req, res) => {
  try {
    const {
      scenarioName,
      disasterType,
      telemetry,
      nodes,
      edges,
      imageBase64,
      mimeType,
      scenarioImagePath,
      customPrompt,
    } = req.body ?? {};

    const ai = getGeminiClient();
    const imagePayload = resolveScenarioImageBytes(
      imageBase64,
      mimeType,
      scenarioImagePath
    );

    const nodeSummary = Array.isArray(nodes)
      ? nodes.map((n: any) => `${n.id} (${n.name}, kind=${n.kind})`).join('; ')
      : '';
    const edgeSummary = Array.isArray(edges)
      ? edges
          .map(
            (e: any) =>
              `${e.id}: ${e.name} [${e.from} <-> ${e.to}] ${e.lengthM}m status=${e.status}`
          )
          .join('; ')
      : '';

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
- Scenario: ${scenarioName || 'Custom Aerial Reconnaissance'}
- Disaster Type: ${disasterType || 'Multimodal Disaster Survey'}
- UAV GNSS & Camera Intrinsics: Lat=${telemetry?.gnssLat}, Lon=${telemetry?.gnssLon}, Alt=${telemetry?.altitudeM}m, Pitch=${telemetry?.pitchDeg}deg, Yaw=${telemetry?.yawDeg}deg, Focal=${telemetry?.focalLengthMm}mm
- Network Nodes: ${nodeSummary || 'Standard field nodes'}
- Road Edges: ${edgeSummary || 'Standard local corridors'}
${customPrompt ? `- Commander Focus Note: ${customPrompt}` : ''}

Inspect the image carefully and return structured detections, 5 agent step outputs, priority sectors, resource deployments, and an executive brief.`;

    const parts: any[] = [];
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
  } catch (err: any) {
    console.error('Agent analysis error:', err);
    const status = err?.status || 500;
    res.status(status).json({
      error:
        err?.message ||
        'Failed to run multi-agent disaster analysis via Gemini API.',
    });
  }
});

app.post('/api/agents/query', async (req, res) => {
  try {
    const { question, contextSummary } = req.body ?? {};
    if (!question || typeof question !== 'string') {
      return res.status(400).json({ error: 'A question string is required.' });
    }

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Operational Mission Context:\n${JSON.stringify(contextSummary, null, 2)}\n\nCommander Question: ${question}`,
      config: {
        systemInstruction:
          'You are the resQnow Spatial Reasoning & Emergency Planning Advisor. Answer concisely and explainably using exact detection IDs, WGS84 coordinates, road segment statuses, georeferencing MPE metrics (against the 10m ISRO benchmark), and deployed response units from the provided mission context. Do not invent coordinates or roads not in context.',
      },
    });

    res.json({ answer: response.text ?? 'No response generated.' });
  } catch (err: any) {
    console.error('Agent query error:', err);
    const status = err?.status || 500;
    res.status(status).json({
      error: err?.message || 'Failed to query mission agents.',
    });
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
