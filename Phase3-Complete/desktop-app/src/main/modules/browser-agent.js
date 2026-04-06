const http = require('http');

class BrowserAgent {
    constructor(localStorage, port = 8080) {
        this.localStorage = localStorage;
        this.port = port;
        this.server = null;
    }

    start() {
        if (this.server) return;

        this.server = http.createServer((req, res) => {
            // Handle CORS so the browser extension can securely send data
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

            // Handle preflight requests
            if (req.method === 'OPTIONS') {
                res.writeHead(200);
                res.end();
                return;
            }

            // Ingest browser usage from extension
            if (req.method === 'POST' && req.url === '/browser-usage') {
                let body = '';
                
                req.on('data', chunk => {
                    body += chunk.toString();
                });
                
                req.on('end', () => {
                    try {
                        const data = JSON.parse(body);
                        if (data && data.items && Array.isArray(data.items)) {
                            data.items.forEach(item => {
                                this.localStorage.saveBrowserUsage(item);
                            });
                            console.log(`[BrowserAgent] Saved ${data.items.length} browser records locally`);
                        }
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ success: true }));
                    } catch (e) {
                        console.error('[BrowserAgent] Error parsing payload:', e.message);
                        res.writeHead(400);
                        res.end('Invalid JSON');
                    }
                });
            } else {
                res.writeHead(404);
                res.end();
            }
        });

        this.server.listen(this.port, '127.0.0.1', () => {
            console.log(`[BrowserAgent] Listening for extension data on http://127.0.0.1:${this.port}`);
        });
    }

    stop() {
        if (this.server) {
            this.server.close();
            this.server = null;
            console.log('[BrowserAgent] Stopped');
        }
    }
}

module.exports = { BrowserAgent };
