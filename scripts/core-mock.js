/**
 * Mock do endpoint interno do Core:
 * GET /internal/jobs/:jobId/notification-info
 *
 * Retorna sempre o mesmo usuário para testes locais.
 */
const http = require('http');

const server = http.createServer((req, res) => {
  const match = req.url?.match(/^\/internal\/jobs\/(.+)\/notification-info$/);

  if (match && req.method === 'GET') {
    const jobId = match[1];
    console.log(`[core-mock] notification-info requested for job ${jobId}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ownerEmail: 'testuser@fiapx.com',
      videoFilename: 'demo-video.mp4',
    }));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(3000, () => {
  console.log('[core-mock] Listening on port 3000');
});
