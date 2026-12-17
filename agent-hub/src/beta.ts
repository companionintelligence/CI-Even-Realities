import { createServer } from 'node:http';
import { betaConfig } from './beta/config.ts';
import { makeBetaRouter } from './beta/router.ts';

const cfg = betaConfig(process.env);
const server = createServer({
  requestTimeout: 30_000, headersTimeout: 10_000, maxHeaderSize: 16_384,
}, makeBetaRouter(cfg));
server.maxConnections = 32;
server.listen(cfg.port, cfg.bind);
