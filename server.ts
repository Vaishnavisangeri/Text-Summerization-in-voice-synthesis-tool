import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import fs from "fs";

// 1. Manually load the .env file and check if it exists
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  console.log(`\x1b[36mℹ Found .env file at: ${envPath}\x1b[0m`);
  dotenv.config({ path: envPath });
} else {
  console.log("\x1b[33m⚠️  No .env file found in the root directory!\x1b[0m");
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        // Try to avoid the WebSocket port conflict
        hmr: { port: 24679 } 
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Handle Port Busy Error
  const startListening = (port: number) => {
    const server = app.listen(port, "0.0.0.0", () => {
      console.log("\n" + "=".repeat(50));
      console.log(`🚀 SERVER STARTED AT: http://localhost:${port}`);
      
      // DIAGNOSTIC CHECK FOR API KEY
      const apiKey = process.env.GEMINI_API_KEY;
      
      if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
        console.log("\x1b[31m%s\x1b[0m", "❌ ERROR: GEMINI_API_KEY is NOT working!");
        console.log("   Reason: The variable is empty or missing in your .env file.");
        console.log("   Action: Open your .env file and ensure it looks like this:");
        console.log("   GEMINI_API_KEY=\"AIzaSy...your_actual_key...\"");
      } else {
        console.log("\x1b[32m%s\x1b[0m", "✅ API KEY: Loaded successfully.");
        console.log(`   Key starts with: ${apiKey.substring(0, 6)}...`);
      }
      console.log("=".repeat(50) + "\n");
    });

    server.on('error', (e: any) => {
      if (e.code === 'EADDRINUSE') {
        console.log(`Port ${port} is busy, trying ${port + 1}...`);
        startListening(port + 1);
      }
    });
  };

  startListening(PORT);
}

startServer();
