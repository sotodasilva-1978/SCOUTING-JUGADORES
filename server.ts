import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import laPreferenteHandler from "./api/lapreferente";
import futgalHandler from "./api/futgal";

dotenv.config({ quiet: true });

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // API routes
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // En Vercel lo sirve api/lapreferente.ts
  app.get("/api/lapreferente", (req, res) => laPreferenteHandler(req, res));
  // En Vercel lo sirve api/futgal.ts
  app.get("/api/futgal", (req, res) => futgalHandler(req, res));


  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.use('/assets', express.static(path.join(process.cwd(), 'assets')));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
