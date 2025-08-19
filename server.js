const express = require('express');
const path = require('path');
const fs = require('fs');
const swaggerUi = require('swagger-ui-express');

const app = express();
const PORT = 3000;
const DB_PATH = path.join(__dirname, 'database.json');
const SESSIONS_DIR = path.join(__dirname, 'sessions');

// Ensure directories
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR);

// --- ANSI Color Codes for Logging ---
const colors = {
  reset: "\x1b[0m",
  fg: {
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    magenta: "\x1b[35m",
    cyan: "\x1b[36m",
  }
};

// --- Swagger API Documentation Setup ---
const swaggerDocument = JSON.parse(fs.readFileSync(path.join(__dirname, 'swagger.json'), 'utf8'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// --- Middleware ---
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// --- Page Routing ---
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/products', (req, res) => res.sendFile(path.join(__dirname, 'products.html')));
app.get('/straps', (req, res) => res.sendFile(path.join(__dirname, 'straps.html')));
app.get('/replay', (req, res) => res.sendFile(path.join(__dirname, 'replay.html')));

// --- Helper functions ---
const readDB = () => JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
const writeDB = (data) => fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));

// --- Session Endpoints ---
app.post('/api/save-session', (req, res) => {
  console.log(`${colors.fg.green}[API] POST /api/save-session - Received session data.${colors.reset}`);
  try {
    const incomingData = req.body;
    if (!incomingData || !incomingData.sessionID || !incomingData.events) {
      throw new Error("Invalid session data received.");
    }
    const fileName = `${incomingData.sessionID}.json`;
    const filePath = path.join(SESSIONS_DIR, fileName);

    if (fs.existsSync(filePath)) {
      console.log(`${colors.fg.yellow}[API] POST /api/save-session - Merging events.${colors.reset}`);
      const existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      existing.events.push(...incomingData.events);
      existing.events.sort((a, b) => a.timestamp - b.timestamp);
      existing.startTime = existing.events[0]?.timestamp;
      fs.writeFileSync(filePath, JSON.stringify(existing, null, 2));
    } else {
      console.log(`${colors.fg.green}[API] POST /api/save-session - Creating new session file.${colors.reset}`);
      const newSessionData = {
        userID: incomingData.userID,
        sessionID: incomingData.sessionID,
        startTime: incomingData.events[0]?.timestamp,
        events: incomingData.events.sort((a, b) => a.timestamp - b.timestamp)
      };
      fs.writeFileSync(filePath, JSON.stringify(newSessionData, null, 2));
    }

    console.log(`${colors.fg.green}[API] POST /api/save-session - Saved ${fileName}.${colors.reset}`);
    triggerSummarizer(fileName);          // <- new hook
    res.status(200).json({ success: true });
  } catch (error) {
    console.error(`${colors.fg.red}[API] POST /api/save-session - Error:`, error, colors.reset);
    res.status(500).json({ success: false });
  }
});

app.get('/api/sessions', (req, res) => {
  console.log(`${colors.fg.green}[API] GET /api/sessions - Request received.${colors.reset}`);
  try {
    const files = fs.readdirSync(SESSIONS_DIR);
    const sessions = files
      .filter(f => f.endsWith('.json'))
      .map(f => {
        try {
          const d = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), 'utf8'));
          return d.userID && d.startTime ? { file: f, userID: d.userID, startTime: d.startTime } : null;
        } catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => b.startTime - a.startTime);
    res.json(sessions);
  } catch (error) {
    console.error(`${colors.fg.red}[API] GET /api/sessions - Error:`, error, colors.reset);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.delete('/api/sessions', (req, res) => {
  console.log(`${colors.fg.green}[API] DELETE /api/sessions - Request received.${colors.reset}`);
  try {
    fs.readdirSync(SESSIONS_DIR)
      .filter(f => f.endsWith('.json'))
      .forEach(f => fs.unlinkSync(path.join(SESSIONS_DIR, f)));
    res.status(200).json({ success: true, message: 'All sessions cleared.' });
  } catch (error) {
    console.error(`${colors.fg.red}[API] DELETE /api/sessions - Error:`, error, colors.reset);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// --- Other API Endpoints (unchanged) ---
app.get('/api/watches', (req, res) => {
  try { res.json(readDB().watches); } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.get('/api/straps', (req, res) => {
  try { res.json(readDB().straps); } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.get('/api/cart', (req, res) => {
  try { res.json(readDB().cart || []); } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.post('/api/cart', (req, res) => {
  try {
    const { productId, quantity } = req.body;
    if (!productId || !quantity) return res.status(400).json({ error: 'productId and quantity required.' });
    const db = readDB();
    const allProducts = [...db.watches, ...db.straps];
    const product = allProducts.find(p => p.id === productId);
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    const idx = db.cart.findIndex(i => i.productId === productId);
    if (idx > -1) db.cart[idx].quantity += quantity;
    else db.cart.push({ productId, name: product.name, price: product.price, quantity });
    writeDB(db);
    res.json({ success: true, message: `${product.name} added to cart.` });
  } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.delete('/api/cart', (req, res) => {
  try {
    const db = readDB();
    db.cart = [];
    writeDB(db);
    res.json({ success: true, message: 'Cart cleared.' });
  } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.post('/api/profile', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'email and password required.' });
    const db = readDB();
    if (db.users.find(u => u.email === email)) return res.status(409).json({ error: 'User exists.' });
    db.users.push({ email, password });
    writeDB(db);
    res.status(201).json({ message: 'Profile created!' });
  } catch { res.status(500).json({ error: 'Internal Server Error' }); }
});
app.get('/api/system-health', (req, res) => {
  console.log(`${colors.fg.red}[API] GET /api/system-health - hanging intentionally...${colors.reset}`);
});

// --- Auto-Summarization ---
const { spawn } = require('child_process');
const SUMMARIES_DIR = path.join(__dirname, 'summaries');
const PROCESSED_DIR = path.join(__dirname, 'sessions_processed');
[SUMMARIES_DIR, PROCESSED_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});
function triggerSummarizer(fileName) {
  const child = spawn('node', ['autoSummarize.js', fileName], { cwd: __dirname, stdio: 'inherit' });
  child.on('exit', code => console.log(`[Auto-Summarizer] ${fileName} exit code ${code}`));
}

// --- Server Start ---
app.listen(PORT, () => {
  console.log(`${colors.fg.cyan}[SERVER] Backend running at http://localhost:${PORT}${colors.reset}`);
  console.log(`${colors.fg.cyan}[SERVER] API docs at http://localhost:${PORT}/api-docs${colors.reset}`);
});
