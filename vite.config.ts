import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const ttsPlugin = () => ({
  name: 'tts-api',
  configureServer(server: any) {
    server.middlewares.use(async (req: any, res: any, next: any) => {
      if (req.url && (req.url.startsWith('/api/hospitality-device') || req.url.startsWith('/api/hospitality-admin'))) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleHospitalityHttpRequest } = await import('./src/services/hospitalityGatewayServer.mjs');
          await handleHospitalityHttpRequest(req, res);
          return;
        } catch (err: any) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Hospitality gateway error' }));
          }
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/hr-email-send')) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleHrDirectMailHttpRequest } = await import('./src/services/hrDirectMailServer.mjs');
          await handleHrDirectMailHttpRequest(req, res);
          return;
        } catch (err: any) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, errorAr: err?.message || 'HR Direct Mail server error' }));
          }
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/signage-scan')) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleSignageNetworkScanHttpRequest } = await import(
            './src/services/signageNetworkScannerServer.mjs'
          );
          await handleSignageNetworkScanHttpRequest(req, res);
          return;
        } catch (err: any) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                errorAr: err?.message || 'Signage LAN scanner server error',
              })
            );
          }
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/biometric-scan')) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleBiometricNetworkScanHttpRequest } = await import(
            './src/services/biometricNetworkScannerServer.mjs'
          );
          await handleBiometricNetworkScanHttpRequest(req, res);
          return;
        } catch (err: any) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                errorAr: err?.message || 'Biometric LAN scanner server error',
              })
            );
          }
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/biometric-live-punches')) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleLiveBiometricPunchesHttpRequest } = await import(
            './src/services/biometricNetworkScannerServer.mjs'
          );
          await handleLiveBiometricPunchesHttpRequest(req, res);
          return;
        } catch (err: any) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, errorAr: err?.message || 'Live punches API error' }));
          }
          return;
        }
      }

      if (
        req.url &&
        (req.url.startsWith('/iclock/cdata') ||
          req.url.startsWith('/iclock/getrequest') ||
          req.url.startsWith('/iclock/devicecmd'))
      ) {
        const acceptHeader = String(req.headers?.accept || '').toLowerCase();
        // If opened by a human in a web browser (Chrome/Edge/Safari sends Accept: text/html),
        // fall through to Vite SPA index.html so the Arabic Network Biometrics UI renders directly!
        if (req.method === 'GET' && acceptHeader.includes('text/html') && req.url.startsWith('/iclock/cdata')) {
          next();
          return;
        }

        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { handleZktecoAdmsIclockHttpRequest } = await import(
            './src/services/biometricNetworkScannerServer.mjs'
          );
          await handleZktecoAdmsIclockHttpRequest(req, res);
          return;
        } catch {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('OK');
          return;
        }
      }

      if (
        req.url &&
        (req.url.startsWith('/api/edge-context') || req.url.startsWith('/api/device-telemetry')) &&
        req.method === 'GET'
      ) {
        const forwarded = String(req.headers?.['x-forwarded-for'] || '')
          .split(',')[0]
          .trim();
        const rawSocketIp = String(req.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/i, '');
        const clientIp =
          forwarded ||
          (rawSocketIp === '::1' ? '127.0.0.1' : rawSocketIp) ||
          '127.0.0.1';
        const ipVersion = clientIp.includes(':') ? 'IPv6' : 'IPv4';
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify({
            ok: true,
            provider: 'local-dev',
            domain: String(req.headers?.host || 'localhost'),
            environment: 'development',
            timestamp: new Date().toISOString(),
            clientIp,
            ipVersion,
            userAgent: String(req.headers?.['user-agent'] || ''),
            network: {
              clientIp,
              ipVersion,
              colo: 'LOCAL',
              country: 'SA',
              city: 'Riyadh (Dev)',
              httpProtocol: `HTTP/${req.httpVersion || '1.1'}`,
              tlsVersion: 'Local Dev',
              tlsCipher: null,
              asn: null,
              asOrganization: 'Local Development Network',
            },
            security: {
              zeroTrustActive: false,
              zeroTrustUser: null,
              turnstileEnforced: false,
              supabaseProxyReady: false,
              wafManaged: false,
              hstsPreload: false,
              postQuantumTls: false,
              dpopBoundSessions: true,
              edgeFieldVaultReady: true,
            },
          })
        );
        return;
      }

      if (
        req.url &&
        (req.url.startsWith('/api/crypto/verify-dpop') || req.url.startsWith('/api/crypto/field-vault'))
      ) {
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.setHeader('Access-Control-Allow-Origin', String(req.headers?.origin || '*'));
          res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, DPoP, X-Device-Jkt');
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: 'method_not_allowed' }));
          return;
        }
        try {
          // @ts-ignore - Dynamic import of pure ESM Cloudflare Worker crypto helpers
          const { verifyEdgeDpopProof, handleEdgeFieldVaultAction } = await import(
            './cloudflare/edge-worker.mjs'
          );
          const rawChunks: Buffer[] = [];
          for await (const chunk of req) {
            rawChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const rawBodyStr = Buffer.concat(rawChunks).toString('utf8');
          const host = String(req.headers?.host || 'localhost:5173');
          const fullUrl = `http://${host}${req.url}`;

          const dpopRes = await verifyEdgeDpopProof({
            dpopHeader: String(req.headers?.dpop || ''),
            method: 'POST',
            requestUrl: fullUrl,
          });
          if (!dpopRes.ok) {
            res.statusCode = dpopRes.status || 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: dpopRes.error }));
            return;
          }

          if (req.url.startsWith('/api/crypto/verify-dpop')) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                ok: true,
                verified: true,
                algorithm: 'ES256',
                jkt: dpopRes.jkt,
                jti: dpopRes.jti,
                replayProtected: true,
              })
            );
            return;
          }

          const body = rawBodyStr ? JSON.parse(rawBodyStr) : {};
          const devMasterSecret =
            process.env.ERP_FIELD_MASTER_KEY || 'kas-dev-local-only-ephemeral-vault-seed-2026';
          const vaultOut = await handleEdgeFieldVaultAction({
            masterSecret: devMasterSecret,
            action: body?.action,
            companyId: body?.companyId,
            fields: body?.fields,
          });
          const { status, ...respBody } = vaultOut;
          res.statusCode = status || 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ...respBody, dpopJkt: dpopRes.jkt }));
          return;
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'crypto_dev_error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/hr-verify-office-scene') && req.method === 'POST') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: true,
            aiEvaluated: false,
            isOfficeEnvironment: true,
            environmentType: 'OFFICE',
            personVisible: true,
            monitorVisible: true,
            confidence: 88,
            detectedObjectsAr: ['مكتب عمل', 'كرسي مكتبي', 'شاشة كمبيوتر'],
            verdictAr: 'بيئة مكتبية معتمدة (وضع التطوير المحلي)',
          })
        );
        return;
      }

      if (req.url && req.url.startsWith('/api/health')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            status: 'healthy',
            timestamp: new Date().toISOString(),
            version: '3.0.0-enterprise',
            checks: {
              database: 'connected',
              realtime: 'ready',
              zatcaEngine: 'operational',
              multiTenancyRls: 'enforced',
            },
          })
        );
        return;
      }

      // Unified External AI Models & Agents Control Plane (dev parity with /api/ai-providers/* and /api/ai-vision)
      if (req.url && req.url.startsWith('/api/ai-providers/')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        try {
          const fsMod = await import('node:fs');
          const vaultFile = './.ai-gateway-vault.local';
          const customKvRead = async () => {
            if (!fsMod.existsSync(vaultFile)) return null;
            try {
              return JSON.parse(fsMod.readFileSync(vaultFile, 'utf8'));
            } catch {
              return null;
            }
          };
          const customKvWrite = async (_k: string, val: unknown) => {
            fsMod.writeFileSync(vaultFile, JSON.stringify(val, null, 2), { mode: 0o600 });
          };
          // @ts-ignore - pure ESM Node/Edge helper
          const uag = await import('./scripts/lib/unifiedAiGateway.mjs');
          const cleanPath = req.url.split('?')[0];

          if (cleanPath === '/api/ai-providers/config' && req.method === 'GET') {
            const { config, secrets } = await uag.loadUnifiedAiRuntimeState(process.env, customKvRead);
            res.statusCode = 200;
            res.end(JSON.stringify(uag.buildPublicAiConfigResponse(config, secrets, process.env)));
            return;
          }

          if (
            (cleanPath === '/api/ai-providers/config' || cleanPath === '/api/ai-providers/test') &&
            req.method === 'POST'
          ) {
            const rawBody = await new Promise<string>((resolve, reject) => {
              let data = '';
              req.on('data', (chunk: any) => {
                data += chunk;
                if (data.length > 256 * 1024) {
                  reject(new Error('Payload too large'));
                  req.destroy();
                }
              });
              req.on('end', () => resolve(data));
            });
            const body = JSON.parse(rawBody || '{}');

            if (cleanPath === '/api/ai-providers/config') {
              const updated = await uag.saveUnifiedAiRuntimeState({
                incomingConfig: body?.config,
                incomingSecrets: body?.secrets,
                actorEmail: 'local-admin@kas.sa',
                env: process.env,
                customKvRead,
                customKvWrite,
              });
              res.statusCode = 200;
              res.end(JSON.stringify(updated));
              return;
            }

            const pingRes = await uag.testUnifiedAiProviderConnection({
              providerId: body?.providerId,
              draftConfig: body?.config,
              draftApiKey: body?.apiKey,
              testPrompt: body?.testPrompt,
              env: process.env,
              customKvRead,
            });
            res.statusCode = 200;
            res.end(JSON.stringify(pingRes));
            return;
          }

          res.statusCode = 404;
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        } catch (err: any) {
          res.statusCode = 502;
          res.end(JSON.stringify({ ok: false, error: err?.message || 'AI providers gateway error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/ai-vision') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        try {
          const rawBody = await new Promise<string>((resolve, reject) => {
            let data = '';
            req.on('data', (chunk: any) => {
              data += chunk;
              if (data.length > 7 * 1024 * 1024) {
                reject(new Error('Image payload too large'));
                req.destroy();
              }
            });
            req.on('end', () => resolve(data));
          });
          const body = JSON.parse(rawBody || '{}');
          const imageDataUrl = String(body?.imageDataUrl || '').trim();
          if (!imageDataUrl.startsWith('data:image/')) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: 'invalid_image' }));
            return;
          }
          const fsMod = await import('node:fs');
          const vaultFile = './.ai-gateway-vault.local';
          const customKvRead = async () => {
            if (!fsMod.existsSync(vaultFile)) return null;
            try {
              return JSON.parse(fsMod.readFileSync(vaultFile, 'utf8'));
            } catch {
              return null;
            }
          };
          // @ts-ignore - pure ESM Node/Edge helper
          const uag = await import('./scripts/lib/unifiedAiGateway.mjs');
          const out = await uag.executeUnifiedAiVision({
            imageDataUrl,
            visionPrompt: typeof body?.prompt === 'string' ? body.prompt : undefined,
            documentType: typeof body?.documentType === 'string' ? body.documentType : 'auto',
            moduleId: typeof body?.module === 'string' ? body.module : 'document_ocr',
            companyId: typeof body?.companyId === 'string' ? body.companyId : 'SAF',
            env: process.env,
            customKvRead,
          });
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ok: true,
              content: out.content,
              model: out.model,
              provider: out.provider,
              fallbackUsed: Boolean(out.fallbackUsed),
            })
          );
          return;
        } catch (err: any) {
          res.statusCode = 502;
          res.end(JSON.stringify({ ok: false, error: err?.message || 'vision_gateway_error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/ai-chat') && req.method === 'POST') {
        try {
          const body = await new Promise<string>((resolve, reject) => {
            let data = '';
            req.on('data', (chunk: any) => {
              data += chunk;
              if (data.length > 256 * 1024) {
                reject(new Error('Payload too large'));
                req.destroy();
              }
            });
            req.on('end', () => resolve(data));
          });
          const payload = JSON.parse(body || '{}');
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { sanitizeChatMessages } = await import('./src/services/cloudflareAiVoiceServer.mjs');
          const messages = sanitizeChatMessages(payload.messages) || [];
          if (messages.length === 0) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Invalid messages' }));
            return;
          }

          const fsMod = await import('node:fs');
          const vaultFile = './.ai-gateway-vault.local';
          const customKvRead = async () => {
            if (!fsMod.existsSync(vaultFile)) return null;
            try {
              return JSON.parse(fsMod.readFileSync(vaultFile, 'utf8'));
            } catch {
              return null;
            }
          };

          // 1. Unified External AI Models & Agents Router (OpenAI ChatGPT, Assistants, Claude, Gemini, Azure, Custom Agent, Cloudflare AI)
          try {
            // @ts-ignore - pure ESM Node/Edge helper
            const uag = await import('./scripts/lib/unifiedAiGateway.mjs');
            const out = await uag.executeUnifiedAiChat({
              messages,
              moduleId: typeof payload?.module === 'string' ? payload.module : 'copilot',
              companyId: typeof payload?.companyId === 'string' ? payload.companyId : 'SAF',
              persona: payload?.persona === 'faris' ? 'faris' : 'noura',
              preferJson: Boolean(payload?.preferJson),
              overrideProvider: typeof payload?.provider === 'string' ? payload.provider : undefined,
              overrideModel: typeof payload?.overrideModel === 'string' ? payload.overrideModel : undefined,
              env: process.env,
              customKvRead,
            });
            if (out?.content) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(
                JSON.stringify({
                  content: out.content,
                  model: out.model,
                  provider: out.provider,
                  fallbackUsed: Boolean(out.fallbackUsed),
                })
              );
              return;
            }
          } catch {
            // Proceed to local Ollama fallback below if configured provider/Cloudflare REST unavailable
          }

          // 2. Fallback to local Ollama if running
          try {
            const ollamaCtrl = new AbortController();
            const ollamaTimer = setTimeout(() => ollamaCtrl.abort(), 1200);
            const ollamaRes = await fetch('http://127.0.0.1:11434/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: payload.model || 'qwen2.5:7b',
                messages,
                stream: false,
                options: { temperature: 0.35, num_predict: 700 },
              }),
              signal: ollamaCtrl.signal,
            });
            clearTimeout(ollamaTimer);
            if (ollamaRes.ok) {
              const ollamaData: any = await ollamaRes.json();
              const content = ollamaData?.message?.content;
              if (content) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ content, model: ollamaData.model || 'ollama-local' }));
                return;
              }
            }
          } catch (_) {
            // ignore
          }

          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'AI brain unavailable' }));
          return;
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'AI chat gateway error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/hr-extract-candidates-vision') && req.method === 'POST') {
        try {
          const body = await new Promise<string>((resolve, reject) => {
            let data = '';
            req.on('data', (chunk: any) => {
              data += chunk;
              if (data.length > 7 * 1024 * 1024) {
                reject(new Error('Image payload too large'));
                req.destroy();
              }
            });
            req.on('end', () => resolve(data));
          });
          const payload = JSON.parse(body || '{}');
          const imageDataUrl = String(payload?.imageDataUrl || '').trim();
          if (!imageDataUrl.startsWith('data:image/')) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Invalid imageDataUrl' }));
            return;
          }

          const fsMod = await import('node:fs');
          const vaultFile = './.ai-gateway-vault.local';
          const customKvRead = async () => {
            if (!fsMod.existsSync(vaultFile)) return null;
            try {
              return JSON.parse(fsMod.readFileSync(vaultFile, 'utf8'));
            } catch {
              return null;
            }
          };

          try {
            // @ts-ignore - pure ESM Node/Edge helper
            const uag = await import('./scripts/lib/unifiedAiGateway.mjs');
            const uVis = await uag.executeUnifiedAiVision({
              imageDataUrl,
              documentType: 'candidates_sheet',
              moduleId: 'document_ocr',
              env: process.env,
              customKvRead,
            });
            if (uVis?.content) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ ok: true, content: uVis.content, model: uVis.model, provider: uVis.provider }));
              return;
            }
          } catch {
            // fall through to Cloudflare AI direct helper
          }

          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { extractCandidatesVisionCloudflareAi } = await import('./src/services/cloudflareAiVoiceServer.mjs');
          const visionOut = await extractCandidatesVisionCloudflareAi(imageDataUrl);
          if (visionOut?.content) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify({ ok: true, content: visionOut.content, model: visionOut.model }));
            return;
          }

          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: 'vision_unavailable' }));
          return;
        } catch {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: 'vision_gateway_error' }));
          return;
        }
      }

      // VoiceStudio cloned-voice bridge: GET = status/voices, POST = full (blocking) generation
      if (req.url && req.url.startsWith('/api/voicestudio')) {
        try {
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const vs = await import('./src/services/voiceStudioTtsServer.mjs');
          if (req.method === 'GET') {
            const up = await vs.isVoiceStudioUp();
            const voices = up ? await vs.listVoiceStudioVoices().catch(() => []) : [];
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ up, config: vs.getVoiceStudioConfig(), voices }));
            return;
          }
          const body = await new Promise<string>((resolve) => {
            let data = '';
            req.on('data', (chunk: any) => { data += chunk; });
            req.on('end', () => resolve(data));
          });
          const json = JSON.parse(body || '{}');
          const persona = json.persona === 'faris' ? 'faris' : 'noura';

          // Handle voice assignment action
          if (json.action === 'assign' || json.action === 'set-voice') {
            const assigned = vs.setVoiceStudioVoice(persona, json.voiceId);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, persona, voiceId: assigned, config: vs.getVoiceStudioConfig() }));
            return;
          }

          const text = String(json.text || '').trim();
          if (!text) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'text is required' }));
            return;
          }
          const audio = await vs.synthesizeVoiceStudio(text, persona, { waitMs: Infinity });
          if (!audio) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'VoiceStudio is not running or no cloned voice is configured for this persona' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Length', String(audio.length));
          res.end(audio);
          return;
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err?.message || 'VoiceStudio bridge error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/tts')) {
        try {
          let rawText = '';
          let persona = 'noura';

          if (req.method === 'POST') {
            const body = await new Promise<string>((resolve) => {
              let data = '';
              req.on('data', (chunk: any) => { data += chunk; });
              req.on('end', () => resolve(data));
            });
            try {
              const json = JSON.parse(body);
              rawText = json.text || '';
              persona = json.persona || 'noura';
            } catch (_) {}
          } else {
            const parsedUrl = new URL(req.url, 'http://127.0.0.1:5180');
            rawText = parsedUrl.searchParams.get('text') || '';
            persona = parsedUrl.searchParams.get('persona') || 'noura';
          }

          const text = rawText
            .replace(/\{[\s\S]*?\}/g, '')
            .replace(/```[\s\S]*?```/g, '')
            .replace(/[*_#`~]/g, '')
            .replace(/•/g, '، ')
            .replace(/\|/g, '، ')
            .replace(/\(.*?\)/g, '')
            .replace(/\[.*?\]/g, '')
            .replace(/https?:\/\/\S+/g, '')
            .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F100}-\u{1F1FF}\u{1F200}-\u{1F2FF}]/gu, '')
            .replace(/[\n\r]+/g, '، ')
            .replace(/\+/g, ' زائد ')
            .replace(/\s+/g, ' ')
            .trim();

          if (!text) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Text parameter is required' }));
            return;
          }

          // Hybrid chain: 1) static Salim/Noura clips + real cloned VoiceStudio (if running)
          //               2) optional ElevenLabs cloned cloud voice (if ELEVENLABS_API_KEY is set)
          //               3) legacy Edge neural (only when EDGE_TTS_TRUSTED_CLIENT_TOKEN is set)
          const safeText = text.slice(0, 600);
          const safePersona = persona === 'faris' ? 'faris' : 'noura';
          // @ts-ignore - Dynamic import of pure ESM Node helper
          const { synthesizeVoiceStudio } = await import('./src/services/voiceStudioTtsServer.mjs');
          let audioBuffer: Uint8Array | null = await synthesizeVoiceStudio(safeText, safePersona, { waitMs: 6000 });
          let engine = 'voicestudio';

          if (!audioBuffer) {
            // @ts-ignore - Dynamic import of pure ESM Node helper
            const { synthesizeElevenLabsSpeech } = await import('./src/services/cloudflareAiVoiceServer.mjs');
            audioBuffer = await synthesizeElevenLabsSpeech(safeText, safePersona);
            engine = 'elevenlabs';
          }

          if (!audioBuffer && process.env.EDGE_TTS_TRUSTED_CLIENT_TOKEN) {
            // @ts-ignore - Dynamic import of pure ESM Node helper
            const { synthesizeSaudiEdgeTts } = await import('./src/services/saudiEdgeTtsServer.mjs');
            audioBuffer = (await synthesizeSaudiEdgeTts(safeText, safePersona)) as Uint8Array;
            engine = 'edge';
          }

          if (!audioBuffer) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'No server TTS engine available' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('X-TTS-Engine', engine);
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Length', String(audioBuffer.length));
          res.setHeader('Cache-Control', 'no-store');
          res.end(audioBuffer);
          return;
        } catch (err: any) {
          console.warn('[TTS Dev Plugin] Execution error:', err?.message);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'TTS generation failed' }));
          }
          return;
        }
      }

      // Marketing Group Websites Gateway (dev parity with Cloudflare Edge /api/marketing-sites/*)
      if (req.url && req.url.startsWith('/api/marketing-sites/')) {
        try {
          const parsedUrl = new URL(req.url, 'http://localhost:5180');
          const rawBody =
            req.method === 'POST'
              ? await new Promise<string>((resolve) => {
                  let buf = '';
                  req.on('data', (chunk: any) => {
                    buf += chunk;
                  });
                  req.on('end', () => resolve(buf));
                })
              : '{}';
          // @ts-ignore - pure ESM Node helper
          const gw = await import('./scripts/lib/marketingSitesGateway.mjs');
          const out = await gw.handleMarketingSitesGateway({
            method: req.method || 'GET',
            pathname: parsedUrl.pathname,
            origin: `http://${req.headers.host || 'localhost:5180'}`,
            body: JSON.parse(rawBody || '{}'),
            country: 'SA',
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
          });
          res.statusCode = out.status;
          for (const [hk, hv] of Object.entries(out.headers || {})) {
            res.setHeader(hk, String(hv));
          }
          if (out.rawBody !== undefined) {
            res.end(out.rawBody);
          } else {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(out.jsonBody || {}));
          }
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Gateway error' }));
        }
        return;
      }

      // Recruitment AI Voice (Unifonic) & WhatsApp Cloud Gateway (dev parity with /api/voice-agent/*)
      if (req.url && req.url.startsWith('/api/voice-agent/')) {
        try {
          const parsedUrl = new URL(req.url, 'http://localhost:5180');
          const rawBody =
            req.method === 'POST'
              ? await new Promise<string>((resolve, reject) => {
                  let buf = '';
                  req.on('data', (chunk: any) => {
                    buf += chunk;
                    if (buf.length > 256 * 1024) {
                      reject(new Error('Payload too large'));
                      req.destroy();
                    }
                  });
                  req.on('end', () => resolve(buf));
                })
              : '';
          let parsedBody: Record<string, unknown> = {};
          if (rawBody) {
            const ctype = String(req.headers['content-type'] || '').toLowerCase();
            if (ctype.includes('application/x-www-form-urlencoded')) {
              parsedBody = Object.fromEntries(new URLSearchParams(rawBody).entries());
            } else {
              parsedBody = JSON.parse(rawBody);
            }
          }
          // @ts-ignore - pure ESM Node helper
          const vgw = await import('./scripts/lib/recruitmentVoiceGateway.mjs');
          const out = await vgw.handleRecruitmentVoiceGateway({
            method: req.method || 'GET',
            pathname: parsedUrl.pathname,
            searchParams: parsedUrl.searchParams,
            origin: `http://${req.headers.host || 'localhost:5180'}`,
            rawBody,
            body: parsedBody,
            headers: req.headers || {},
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
            unifonicAppSid: process.env.UNIFONIC_APP_SID || '',
            unifonicVoiceSecret: process.env.UNIFONIC_VOICE_SECRET || '',
            callerIds: {
              SAF: process.env.UNIFONIC_CALLER_ID_SAF || '',
              TOP: process.env.UNIFONIC_CALLER_ID_TOP || '',
              YAQ: process.env.UNIFONIC_CALLER_ID_YAQ || '',
              DAR: process.env.UNIFONIC_CALLER_ID_DAR || '',
            },
            salesTransferNumbers: {
              SAF: process.env.UNIFONIC_TRANSFER_SAF || '+966543389314',
              TOP: process.env.UNIFONIC_TRANSFER_TOP || '+966543389314',
              YAQ: process.env.UNIFONIC_TRANSFER_YAQ || '+966543389314',
              DAR: process.env.UNIFONIC_TRANSFER_DAR || '+966543389314',
            },
            whatsappAccessToken: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '',
            whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
            whatsappVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '',
            whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || '',
          });
          res.statusCode = out.status;
          for (const [hk, hv] of Object.entries(out.headers || {})) {
            res.setHeader(hk, String(hv));
          }
          if (out.rawBody !== undefined) {
            res.end(out.rawBody);
          } else {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(out.jsonBody || {}));
          }
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Voice gateway error' }));
        }
        return;
      }

      // Free Browser-to-Mobile WebRTC Softphone Gateway (dev parity with /api/webrtc-phone/*)
      if (req.url && req.url.startsWith('/api/webrtc-phone/')) {
        try {
          const parsedUrl = new URL(req.url, 'http://localhost:5180');
          const rawBody =
            req.method === 'POST'
              ? await new Promise<string>((resolve, reject) => {
                  let buf = '';
                  req.on('data', (chunk: any) => {
                    buf += chunk;
                    if (buf.length > 256 * 1024) {
                      reject(new Error('Payload too large'));
                      req.destroy();
                    }
                  });
                  req.on('end', () => resolve(buf));
                })
              : '';
          const parsedBody = rawBody ? JSON.parse(rawBody) : {};
          // @ts-ignore - pure ESM Node helper
          const wgw = await import('./scripts/lib/webrtcSoftphoneGateway.mjs');
          const out = await wgw.handleWebrtcSoftphoneGateway({
            method: req.method || 'GET',
            pathname: parsedUrl.pathname,
            searchParams: parsedUrl.searchParams,
            body: parsedBody,
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
            isAuthenticatedErp: true,
          });
          res.statusCode = out.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(out.jsonBody || {}));
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'WebRTC gateway error' }));
        }
        return;
      }

      // Rooted Android GSM AI Gateway (dev parity with /api/gsm-gateway/*)
      if (req.url && req.url.startsWith('/api/gsm-gateway/')) {
        try {
          const parsedUrl = new URL(req.url, 'http://localhost:5180');
          const rawBody =
            req.method === 'POST'
              ? await new Promise<string>((resolve, reject) => {
                  let buf = '';
                  req.on('data', (chunk: any) => {
                    buf += chunk;
                    if (buf.length > 256 * 1024) {
                      reject(new Error('Payload too large'));
                      req.destroy();
                    }
                  });
                  req.on('end', () => resolve(buf));
                })
              : '';
          const parsedBody = rawBody ? JSON.parse(rawBody) : {};
          // @ts-ignore - pure ESM Node helper
          const ggw = await import('./scripts/lib/gsmAndroidGateway.mjs');
          const out = await ggw.handleGsmAndroidGateway({
            method: req.method || 'GET',
            pathname: parsedUrl.pathname,
            searchParams: parsedUrl.searchParams,
            origin: `http://${req.headers.host || 'localhost:5180'}`,
            body: parsedBody,
            headers: req.headers || {},
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
            isAuthenticatedErp: true,
          });
          res.statusCode = out.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(out.jsonBody || {}));
        } catch (err: any) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'GSM gateway error' }));
        }
        return;
      }

      // KAS Supabase Session Bridge (dev parity with Cloudflare Edge /api/auth/supabase-session)
      if (req.url && req.url.startsWith('/api/auth/supabase-session') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const rawBody = await new Promise<string>((resolve) => {
            let buf = '';
            req.on('data', (chunk: any) => {
              buf += chunk;
            });
            req.on('end', () => resolve(buf));
          });
          const body = JSON.parse(rawBody || '{}');
          // @ts-ignore - pure ESM Node helper
          const bridge = await import('./scripts/lib/kasSessionBridge.mjs');
          const fsMod = await import('node:fs');
          const hashes = bridge.extractKasEmployeeHashes(
            fsMod.readFileSync('./src/config/kasEmployeePasswordHashes.ts', 'utf8')
          );
          const employeeMeta = bridge.extractKasEmployeeMetadata
            ? bridge.extractKasEmployeeMetadata(
                fsMod.readFileSync('./src/config/kasAllowedEmails.ts', 'utf8')
              )
            : {};
          const result = await bridge.kasSessionBridge({
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
            anonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '',
            hashes,
            employeeMeta,
            email: body?.email,
            password: body?.password,
            action: body?.action,
            googleEmail: body?.googleEmail,
            firebaseIdToken: body?.firebaseIdToken,
            firebaseProjectId: process.env.VITE_FIREBASE_PROJECT_ID || 'kassr-platform-sa-e3e4a',
            authHeader: req.headers['authorization'] || '',
            provision: body?.provision,
            resendApiKey: process.env.RESEND_API_KEY || '',
            resendFromEmail: process.env.RESEND_FROM_EMAIL || 'KAS Holding HR <HR@kas-erp.com>',
            allowGoTrueFallback: true,
            silentProbe: Boolean(body?.silentProbe),
          });
          res.statusCode = result.status;
          res.end(JSON.stringify(result.body));
        } catch (err: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Session bridge error' }));
        }
        return;
      }

      // Local Dev Parity for Activation & 2FA Email OTP (/api/auth/activation-otp) via Support Email
      if (req.url && (req.url.startsWith('/api/auth/activation-otp') || req.url.startsWith('/api/webauthn/'))) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const rawBody =
            req.method === 'POST'
              ? await new Promise<string>((resolve) => {
                  let buf = '';
                  req.on('data', (chunk: any) => {
                    buf += chunk;
                  });
                  req.on('end', () => resolve(buf));
                })
              : '{}';
          const parsedBody = JSON.parse(rawBody || '{}');
          const devOtpKvStore: Map<string, string> =
            (globalThis as any).__KAS_DEV_OTP_KV__ ||
            ((globalThis as any).__KAS_DEV_OTP_KV__ = new Map<string, string>());
          const devKv = {
            get: async (k: string) => devOtpKvStore.get(k) ?? null,
            put: async (k: string, v: string) => {
              devOtpKvStore.set(k, v);
            },
            delete: async (k: string) => {
              devOtpKvStore.delete(k);
            },
          };
          // @ts-ignore - pure ESM Node helper
          const bridge = await import('./scripts/lib/kasSessionBridge.mjs');
          // @ts-ignore - pure ESM Node helper
          const wa = await import('./scripts/lib/kasWebAuthnGateway.mjs');
          const fsMod = await import('node:fs');
          const hashes = bridge.extractKasEmployeeHashes(
            fsMod.readFileSync('./src/config/kasEmployeePasswordHashes.ts', 'utf8')
          );
          const cleanPath = req.url.split('?')[0];
          const host = String(req.headers?.host || 'localhost:5180');
          const out = await wa.handleKasWebAuthnGateway({
            method: req.method,
            pathname: cleanPath,
            origin: `http://${host}`,
            hostname: host.replace(/:\d+$/, ''),
            ip: '127.0.0.1',
            colo: 'LOCAL',
            body: parsedBody,
            authHeader: req.headers['authorization'] || '',
            kv: devKv,
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
            serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
            hashes,
            verifyPasswordFn: bridge.kasBridgeVerifyPassword || null,
            resendApiKey: process.env.RESEND_API_KEY || '',
            resendFromEmail:
              process.env.RESEND_SUPPORT_EMAIL ||
              process.env.RESEND_FROM_EMAIL ||
              'KAS Technical Support <support@kas-erp.com>',
          });
          res.statusCode = out.status || 200;
          res.end(JSON.stringify(out.body || {}));
        } catch (err: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, errorAr: err?.message || 'OTP gateway error' }));
        }
        return;
      }

      // Server-Side External Agency Authentication Gateway (service_role only)
      if (req.url && req.url.startsWith('/api/external-agency-auth') && req.method === 'POST') {
        const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
        const serviceKey =
          process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (!supabaseUrl || !serviceKey) {
          res.statusCode = 503;
          res.end(JSON.stringify({ ok: false, error: 'Auth gateway not configured' }));
          return;
        }
        try {
          const rawBody = await new Promise<string>((resolve) => {
            let buf = '';
            req.on('data', (chunk: any) => {
              buf += chunk;
            });
            req.on('end', () => resolve(buf));
          });
          const body = JSON.parse(rawBody || '{}');
          const action = typeof body?.action === 'string' ? body.action.trim() : '';
          const identifier =
            typeof body?.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
          const passwordDigest =
            typeof body?.passwordDigest === 'string' ? body.passwordDigest.trim() : '';

          if (!identifier || identifier.length > 160) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: 'Invalid identifier' }));
            return;
          }
          if (
            identifier.endsWith('@kas.sa') ||
            (identifier.endsWith('@alsulaim.sa') && !identifier.endsWith('@agency.alsulaim.sa'))
          ) {
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, data: [] }));
            return;
          }

          let rpcName = '';
          let rpcPayload: Record<string, string> = {};
          if (action === 'resolve') {
            rpcName = 'resolve_external_agency_email';
            rpcPayload = { p_identifier: identifier };
          } else if (action === 'verify') {
            if (!passwordDigest || passwordDigest.length > 256) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'Invalid password digest' }));
              return;
            }
            rpcName = 'verify_external_agency_login';
            rpcPayload = { p_identifier: identifier, p_password_digest: passwordDigest };
          } else {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: 'Unsupported action' }));
            return;
          }

          const rpcResp = await fetch(`${supabaseUrl}/rest/v1/rpc/${rpcName}`, {
            method: 'POST',
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(rpcPayload),
          });
          if (!rpcResp.ok) {
            res.statusCode = 502;
            res.end(JSON.stringify({ ok: false, error: `Upstream HTTP ${rpcResp.status}` }));
            return;
          }
          const data = await rpcResp.json().catch(() => []);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, data: Array.isArray(data) ? data : [] }));
          return;
        } catch (err: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Auth gateway error' }));
          return;
        }
      }

      if (req.url && req.url.startsWith('/api/sentry-tunnel')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end('{}');
        return;
      }

      if (req.url && req.url.startsWith('/api/cdn/')) {
        const p = req.url.split('?')[0];
        let redirectTarget = '';
        if (p === '/api/cdn/google-fonts.css') {
          redirectTarget =
            'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&family=Readex+Pro:wght@300;400;500;600;700&family=Tajawal:wght@400;500;700;800&display=swap';
        } else if (p === '/api/cdn/material-symbols.css') {
          redirectTarget =
            'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200';
        } else if (p.startsWith('/api/cdn/gstatic/')) {
          redirectTarget = `https://fonts.gstatic.com/${p.slice('/api/cdn/gstatic/'.length)}`;
        } else if (p.startsWith('/api/cdn/fontawesome/')) {
          redirectTarget = `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/${p.slice('/api/cdn/fontawesome/'.length)}`;
        }
        if (redirectTarget) {
          try {
            const up = await fetch(redirectTarget);
            if (up.ok) {
              res.statusCode = 200;
              res.setHeader('Content-Type', up.headers.get('Content-Type') || 'text/css; charset=utf-8');
              const buf = Buffer.from(await up.arrayBuffer());
              res.end(buf);
              return;
            }
          } catch {
            // Fall through to clean empty CSS below
          }
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end('/* local-cdn-standby */');
        return;
      }

      next();
    });
  }
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(serverEnv)) {
    if (
      (k.startsWith('HR_MAIL_') ||
        k.startsWith('HR_SMTP_') ||
        k.startsWith('CLOUDFLARE_') ||
        k.startsWith('ELEVENLABS_') ||
        k.startsWith('OPENAI_') ||
        k.startsWith('ANTHROPIC_') ||
        k.startsWith('GEMINI_') ||
        k.startsWith('AZURE_OPENAI_') ||
        k.startsWith('DEEPSEEK_') ||
        k.startsWith('OPENROUTER_') ||
        k.startsWith('CUSTOM_AGENT_') ||
        k === 'AI_DEFAULT_PROVIDER' ||
        k === 'ERP_FIELD_MASTER_KEY' ||
        k.startsWith('RESEND_') ||
        k.startsWith('SUPABASE_') ||
        k === 'VITE_SUPABASE_URL') &&
      process.env[k] === undefined
    ) {
      process.env[k] = v;
    }
  }
  return {
  base: '/',
  plugins: [react(), ttsPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react/jsx-runtime']
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react/jsx-runtime', '@tanstack/react-query']
  },
  server: {
    port: 5180,
    strictPort: false,
    host: '0.0.0.0',
    open: process.env.BROWSER !== 'none',
    watch: {
      usePolling: true,
      interval: 1000,
      ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**']
    }
  },
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('kasMonafasatSeedData.json')) {
            return 'data-kas-monafasat';
          }
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/react-i18next/') ||
            id.includes('node_modules/@tanstack/') ||
            id.includes('node_modules/zustand/')
          ) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/chart.js') || id.includes('node_modules/react-chartjs-2')) {
            return 'vendor-charts';
          }
          if (id.includes('node_modules/jspdf')) {
            return 'vendor-pdf';
          }
          if (id.includes('node_modules/xlsx')) {
            return 'vendor-xlsx';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/date-fns')) {
            return 'vendor-dates';
          }
          if (id.includes('node_modules/@supabase')) {
            return 'vendor-supabase';
          }
          if (id.includes('node_modules/@sentry')) {
            return 'vendor-sentry';
          }
          if (id.includes('node_modules/@microsoft/applicationinsights')) {
            return 'vendor-appinsights';
          }
          if (id.includes('node_modules/zod')) {
            return 'vendor-zod';
          }
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
            return 'vendor-firebase';
          }
        }
      }
    }
  }
  };
})
