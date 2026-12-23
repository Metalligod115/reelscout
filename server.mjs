import http from "node:http";
import fs from "node:fs";
if (fs.existsSync(".env")) process.loadEnvFile();
const { TMDB_KEY, WATCHMODE_KEY, SCORES_FILE, PORT = 4173 } = process.env;
const live = Boolean(TMDB_KEY && WATCHMODE_KEY);
const scores = SCORES_FILE
  ? JSON.parse(fs.readFileSync(SCORES_FILE, "utf8").replace(/^\uFEFF/, ""))
  : {};
const demo = JSON.parse(fs.readFileSync("catalog.json", "utf8"));
const demoLogos = {
  Max: "max_100px.png",
  Netflix: "netflix_100px.png",
  "Paramount+": "paramountPlus_100px.png",
  Prime: "prime_video_100px.png",
  Hulu: "hulu_100px.png",
  Tubi: "tubi_100px.png",
  Pluto: "391_generic_v4.png",
  Peacock: "peacock_100px.png",
  "Disney+": "disneyPlus_100px.png",
};
demo[0].overview =
  "Paul Atreides unites with Chani and the Fremen on a warpath of revenge against the conspirators who destroyed his family.";
demo[0].genres = ["Sci-Fi", "Adventure"];
demo[44].score = null;
const names = [...new Set(demo.flatMap((m) => [...m.cast, ...m.directors]))];
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const credited = (m, name) =>
  m.cast.includes(name) || m.directors.includes(name);
function demoApi(route, id) {
  const m = demo.find((m) => m.id === id);
  switch (route) {
    case "home":
      return { live, movies: demo };
    case "search": {
      const matches = (s) => normalize(s).includes(normalize(id));
      return {
        movies: demo.filter((m) => matches(m.title)),
        people: names.filter(matches).map((name) => ({
          name,
          id: name,
          known: demo
            .filter((m) => credited(m, name))
            .slice(0, 2)
            .map((m) => m.title)
            .join(", "),
        })),
      };
    }
    case "movie":
      return {
        ...m,
        cast: m.cast.map(person),
        directors: m.directors.map(person),
      };
    case "person":
      return {
        name: id,
        movies: demo
          .filter((m) => credited(m, id))
          .map((m) => ({
            ...m,
            acting: m.cast.includes(id),
            directing: m.directors.includes(id),
          })),
      };
    case "sources":
      return m.service
        ? [{ name: m.service, free: ["Tubi", "Pluto"].includes(m.service) }]
        : [];
  }
  function person(name) {
    return { name, id: name };
  }
}
async function json(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
const tmdb = (path, params = {}) =>
  json(
    "https://api.themoviedb.org/3/" +
      path +
      "?" +
      new URLSearchParams({ api_key: TMDB_KEY, ...params }),
  );
const picture = (path, size = "w342") =>
  path ? "https://image.tmdb.org/t/p/" + size + path : null;
function movie(m) {
  const rating = scores[m.id];
  return {
    id: m.id,
    title: m.title,
    year: m.release_date?.slice(0, 4),
    poster: picture(m.poster_path),
    background: picture(m.backdrop_path, "w1280"),
    overview: m.overview,
    runtime: m.runtime,
    genres: m.genres?.map((g) => g.name),
    score:
      Number.isInteger(rating?.score) &&
      rating.score >= 0 &&
      rating.score <= 100 &&
      /^https:\/\/www\.rottentomatoes\.com\/m\//.test(rating.url)
        ? rating.score
        : null,
    url: rating?.url,
  };
}
const cache = new Map();
let providerCatalog;
async function providerLogo(id) {
  if (!live) {
    return Object.hasOwn(demoLogos, id)
      ? "https://cdn.watchmode.com/provider_logos/" + demoLogos[id]
      : null;
  }
  if (!/^\d+$/.test(id)) return null;
  if (!providerCatalog || providerCatalog.expires <= Date.now()) {
    const data = json("https://api.watchmode.com/v1/sources/?regions=US", {
      "X-API-Key": WATCHMODE_KEY,
    }).then((rows) => new Map(rows.map((row) => [String(row.id), row.logo_100px])));
    providerCatalog = { data, expires: Date.now() + 24 * 3600000 };
    data.catch(() => {
      if (providerCatalog.data === data) providerCatalog.expires = Date.now() + 60000;
    });
  }
  return (await providerCatalog.data).get(id);
}
async function sources(id) {
  const cached = cache.get(id);
  if (cached?.expires > Date.now()) return cached.data;
  const data = json(
    "https://api.watchmode.com/v1/title/movie-" +
      id +
      "/sources/?regions=US&apiKey=" +
      encodeURIComponent(WATCHMODE_KEY),
  ).then((rows) => {
    const found = new Map();
    for (const r of rows) {
      if (r.region !== "US" || !["sub", "free"].includes(r.type)) continue;
      found.set(r.source_id + "-" + r.type, {
        id: r.source_id,
        name: r.name,
        free: r.type === "free",
        link: r.web_url,
      });
    }
    return [...found.values()];
  });
  cache.set(id, { data, expires: Date.now() + 3600000 });
  try {
    return await data;
  } catch (e) {
    cache.delete(id);
    throw e;
  }
}
async function liveApi(route, id) {
  if (route === "home") {
    const list = await tmdb("trending/movie/week");
    return {
      live,
      movies: await Promise.all(
        list.results.map((m, i) => (i < 3 ? liveApi("movie", m.id) : movie(m))),
      ),
    };
  }
  if (route === "search") {
    const [films, people] = await Promise.all(
      ["movie", "person"].map((type) => tmdb("search/" + type, { query: id })),
    );
    return {
      movies: films.results.map(movie),
      people: people.results
        .filter((p) => ["Acting", "Directing"].includes(p.known_for_department))
        .map((p) => ({
          name: p.name,
          id: p.id,
          known: p.known_for
            .filter((k) => k.media_type === "movie")
            .map((k) => k.title)
            .join(", "),
        })),
    };
  }
  if (!/^\d+$/.test(id)) throw Error();
  if (route === "sources") return sources(id);
  if (route === "movie") {
    const m = await tmdb("movie/" + id, { append_to_response: "credits" });
    return {
      ...movie(m),
      cast: m.credits.cast.slice(0, 10),
      directors: m.credits.crew.filter((p) => p.job === "Director"),
    };
  }
  if (route === "person") {
    const p = await tmdb("person/" + id, {
      append_to_response: "movie_credits",
    });
    const films = new Map();
    for (const m of p.movie_credits.cast)
      films.set(m.id, { ...movie(m), acting: true, character: m.character });
    for (const m of p.movie_credits.crew.filter((m) => m.job === "Director"))
      films.set(m.id, { ...(films.get(m.id) ?? movie(m)), directing: true });
    return { name: p.name, movies: [...films.values()] };
  }
}
http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname.slice(1) || "index.html";
      if (path === "provider-logo") {
        const logo = await providerLogo(url.searchParams.get("id") || "");
        if (!/^https:\/\/cdn\.watchmode\.com\/(?:provider_logos|logos)\/[\w.-]+\.(?:png|jpe?g|webp)$/i.test(logo)) {
          return res.writeHead(404).end();
        }
        const image = await fetch(logo, {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        const type = image.headers.get("content-type");
        if (!image.ok || !/^image\/(png|jpeg|webp)$/.test(type)) {
          return res.writeHead(404).end();
        }
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "public, max-age=86400" });
        return res.end(Buffer.from(await image.arrayBuffer()));
      }
      if (path.startsWith("api/")) {
        const result = await (live ? liveApi : demoApi)(
          path.slice(4),
          url.searchParams.get("id") || "",
        );
        if (result !== undefined) {
          res.setHeader("Content-Type", "application/json");
          return res.end(JSON.stringify(result));
        }
      }
      if (
        /^(index\.html|app\.js|style\.css|hero\.jpg|assets\/[\w-]+\.(jpg|woff2|txt))$/.test(
          path,
        ) &&
        fs.existsSync(path)
      ) {
        res.setHeader(
          "Content-Type",
          {
            html: "text/html",
            js: "text/javascript",
            css: "text/css",
            jpg: "image/jpeg",
            woff2: "font/woff2",
            txt: "text/plain",
          }[path.split(".").pop()],
        );
        return fs.createReadStream(path).pipe(res);
      }
      res.writeHead(404).end();
    } catch {
      res.writeHead(502).end();
    }
  })
  .listen(Number(PORT), "127.0.0.1", () =>
    console.log("http://127.0.0.1:" + PORT),
  );
