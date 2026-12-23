import http from "node:http";
import fs from "node:fs";
if (fs.existsSync(".env")) process.loadEnvFile();
const { TMDB_KEY, WATCHMODE_KEY, PORT = 4173 } = process.env;
const live = Boolean(TMDB_KEY && WATCHMODE_KEY);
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
const minimumFeatureRuntime = 41;
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
function relevance(label, query) {
  const title = normalize(label);
  const term = normalize(query);
  if (!term) return 0;
  if (title === term) return 4;
  if (title.startsWith(term)) return 3;
  const words = title.split(" ");
  if (
    term.split(" ").every((part) => words.some((word) => word.startsWith(part)))
  )
    return 2;
  return Number(title.replaceAll(" ", "").includes(term.replaceAll(" ", "")));
}
function searchTerms(input) {
  const query = input.trim().replace(/\s+/g, " ");
  const match = query.match(
    /^(.+?)\s+(?:\(((?:18|19|20)\d{2})\)|((?:18|19|20)\d{2}))$/,
  );
  return {
    query,
    title: match?.[1] ?? query,
    year: match?.[2] ?? match?.[3],
    explicitYear: Boolean(match?.[2]),
  };
}
function searchResults(
  movies,
  people,
  { query, title, year, explicitYear },
  demoMode,
) {
  const term = normalize(query);
  const rankedMovies = movies
    .map((m) => {
      const names = [m.title, m.originalTitle].filter(Boolean);
      const exact =
        !explicitYear &&
        names.some((name) => normalize(name) === normalize(query));
      const rank = Math.max(...names.map((name) => relevance(name, title)));
      return {
        item: m,
        rank: exact ? 5 : year && m.year !== year ? 0 : rank,
        eligible: exact || !year || m.year === year,
      };
    })
    .filter(({ rank, eligible }) => eligible && (!demoMode || rank > 0))
    .sort((a, b) => b.rank - a.rank);
  const exactMovie = rankedMovies[0]?.rank === 5;
  const rankedPeople = people
    .map((p) => {
      const rank = relevance(p.name, query);
      const directorName =
        p.role === "Director" &&
        term.length >= 4 &&
        (rank === 4 || normalize(p.name).split(" ").at(-1) === term);
      const directorMatch =
        p.role === "Director" &&
        term.length >= 4 &&
        rank >= 2 &&
        (!exactMovie || directorName);
      return { item: p, rank, directorName, directorMatch };
    })
    .filter(({ rank }) => !demoMode || rank > 0)
    .sort(
      (a, b) =>
        Number(b.directorName) - Number(a.directorName) ||
        b.rank - a.rank ||
        Number(b.directorMatch) - Number(a.directorMatch),
    );
  const topPerson = rankedPeople[0];
  return {
    movies: rankedMovies.map(({ item }) => item),
    people: rankedPeople.map(({ item }) => item),
    peopleFirst:
      !year &&
      Boolean(
        topPerson &&
        (topPerson.directorMatch ||
          topPerson.rank > (rankedMovies[0]?.rank ?? -1)),
      ),
  };
}
const credited = (m, name) =>
  m.cast.includes(name) || m.directors.includes(name);
function demoApi(route, id) {
  const m = demo.find((m) => m.id === id);
  switch (route) {
    case "home":
      return { live, movies: demo };
    case "search": {
      const people = names.map((name) => ({
        name,
        id: name,
        role: demo.some((m) => m.directors.includes(name))
          ? "Director"
          : "Actor",
        known: demo
          .filter((m) => credited(m, name))
          .slice(0, 2)
          .map((m) => m.title)
          .join(", "),
      }));
      return searchResults(demo, people, searchTerms(id), true);
    }
    case "movie":
      return {
        ...m,
        cast: m.cast.map(person),
        directors: m.directors.map(person),
      };
    case "person": {
      const featuresOnly = demo.some((m) => m.directors.includes(id));
      return {
        name: id,
        featuresOnly,
        movies: demo
          .filter(
            (m) =>
              credited(m, id) &&
              (!featuresOnly ||
                (parseInt(m.runtime, 10) >= minimumFeatureRuntime &&
                  Number(m.year) > 0 &&
                  Number(m.year) <= new Date().getFullYear())),
          )
          .map((m) => ({
            ...m,
            acting: m.cast.includes(id),
            directing: m.directors.includes(id),
          })),
      };
    }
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
const featureDetails = new Map();
function releaseDetails(id) {
  const cached = featureDetails.get(id);
  if (cached?.expires > Date.now()) return cached.data;
  const data = tmdb("movie/" + id)
    .then(({ runtime, release_date, video, status }) => ({
      runtime,
      release_date,
      video,
      status,
    }))
    .catch((error) => {
      if (error.message === "404") return {};
      featureDetails.delete(id);
      throw error;
    });
  featureDetails.set(id, { data, expires: Date.now() + 24 * 3600000 });
  return data;
}
async function releasedFeatures(movies) {
  const today = new Date().toISOString().slice(0, 10);
  const featureIds = new Set();
  let next = 0;
  async function checkCredits() {
    while (next < movies.length) {
      const movie = movies[next++];
      const { runtime, release_date, video, status } = await releaseDetails(
        movie.id,
      );
      if (
        !video &&
        status === "Released" &&
        release_date &&
        release_date <= today &&
        runtime >= minimumFeatureRuntime
      )
        featureIds.add(movie.id);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(6, movies.length) }, checkCredits),
  );
  return movies.filter((m) => featureIds.has(m.id));
}
function movie(m) {
  return {
    id: m.id,
    title: m.title,
    year: m.release_date?.slice(0, 4),
    poster: picture(m.poster_path),
    background: picture(m.backdrop_path, "w1280"),
    overview: m.overview,
    runtime: m.runtime,
    genres: m.genres?.map((g) => g.name),
    audienceRating:
      m.vote_count > 0 && Number.isFinite(m.vote_average)
        ? m.vote_average
        : null,
  };
}
const cache = new Map();
let providerCatalog;
function providers() {
  if (!providerCatalog || providerCatalog.expires <= Date.now()) {
    const data = json("https://api.watchmode.com/v1/sources/?regions=US", {
      "X-API-Key": WATCHMODE_KEY,
    }).then((rows) => new Map(rows.map((row) => [String(row.id), row])));
    providerCatalog = { data, expires: Date.now() + 24 * 3600000 };
    data.catch(() => {
      if (providerCatalog.data === data)
        providerCatalog.expires = Date.now() + 60000;
    });
  }
  return providerCatalog.data;
}
async function providerLogo(id) {
  if (!live) {
    return Object.hasOwn(demoLogos, id)
      ? "https://cdn.watchmode.com/provider_logos/" + demoLogos[id]
      : null;
  }
  if (!/^\d+$/.test(id)) return null;
  return (await providers()).get(id)?.logo_100px;
}
const tvBundle =
  /\b(?:youtube tv|directv|spectrum on demand|fubo(?:tv)?|philo|sling tv|hulu\s*\+?\s*live tv|frndly(?: tv)?|xfinity|dish anywhere|verizon fios)\b/i;
async function sources(id) {
  const cached = cache.get(id);
  if (cached?.expires > Date.now()) return cached.data;
  const data = Promise.all([
    providers(),
    json(
      "https://api.watchmode.com/v1/title/movie-" + id + "/sources/?regions=US",
      {
        "X-API-Key": WATCHMODE_KEY,
      },
    ),
  ]).then(([catalog, rows]) => {
    const found = new Map();
    for (const r of rows) {
      if (r.region !== "US" || !["sub", "free"].includes(r.type)) continue;
      const provider = catalog.get(String(r.source_id));
      if (
        r.type === "sub" &&
        (provider?.type === "tve" ||
          [r.name, provider?.name, provider?.host_source].some(
            (name) => name && tvBundle.test(name),
          ))
      )
        continue;
      found.set(r.source_id + "-" + r.type, {
        id: r.source_id,
        name: r.name,
        free: r.type === "free",
        link: r.web_url,
      });
    }
    return [...found.values()];
  });
  cache.set(id, { data, expires: Date.now() + 24 * 3600000 });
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
    const terms = searchTerms(id);
    const { query, title, year, explicitYear } = terms;
    const [films, people, yearMatches] = await Promise.all([
      explicitYear ? null : tmdb("search/movie", { query }),
      explicitYear ? null : tmdb("search/person", { query }),
      year
        ? tmdb("search/movie", { query: title, primary_release_year: year })
        : null,
    ]);
    const uniqueFilms = new Map();
    for (const film of [
      ...(films?.results ?? []),
      ...(yearMatches?.results ?? []),
    ])
      uniqueFilms.set(film.id, {
        ...movie(film),
        originalTitle: film.original_title,
      });
    return searchResults(
      [...uniqueFilms.values()],
      (people?.results ?? [])
        .filter((p) => ["Acting", "Directing"].includes(p.known_for_department))
        .map((p) => ({
          name: p.name,
          id: p.id,
          poster: picture(p.profile_path, "w185"),
          role: p.known_for_department === "Acting" ? "Actor" : "Director",
          known: p.known_for
            .filter((k) => k.media_type === "movie")
            .slice(0, 2)
            .map((k) => k.title)
            .join(", "),
        })),
      terms,
      false,
    );
  }
  if (!/^\d+$/.test(id)) throw Error();
  if (route === "sources") return sources(id);
  if (route === "movie") {
    const m = await tmdb("movie/" + id, {
      append_to_response: "credits,videos",
    });
    const trailers = (m.videos?.results ?? [])
      .filter(
        (v) =>
          v.site === "YouTube" &&
          v.type === "Trailer" &&
          /^[\w-]{11}$/.test(v.key),
      )
      .sort(
        (a, b) =>
          Number(b.official) - Number(a.official) ||
          (b.published_at ?? "").localeCompare(a.published_at ?? ""),
      );
    return {
      ...movie(m),
      trailer: trailers[0]?.key,
      cast: m.credits.cast.slice(0, 10),
      directors: m.credits.crew.filter((p) => p.job === "Director"),
    };
  }
  if (route === "person") {
    const p = await tmdb("person/" + id, {
      append_to_response: "movie_credits",
    });
    const directing = p.movie_credits.crew.filter((m) => m.job === "Director");
    const featuresOnly =
      p.known_for_department === "Directing" || directing.length > 0;
    const films = new Map();
    for (const m of p.movie_credits.cast)
      films.set(m.id, { ...movie(m), acting: true, character: m.character });
    for (const m of directing)
      films.set(m.id, { ...(films.get(m.id) ?? movie(m)), directing: true });
    const movies = [...films.values()];
    return {
      name: p.name,
      featuresOnly,
      movies: featuresOnly ? await releasedFeatures(movies) : movies,
    };
  }
}
http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname.slice(1) || "index.html";
      if (path === "provider-logo") {
        const logo = await providerLogo(url.searchParams.get("id") || "");
        if (
          !/^https:\/\/cdn\.watchmode\.com\/(?:provider_logos|logos)\/[\w.-]+\.(?:png|jpe?g|webp)$/i.test(
            logo,
          )
        ) {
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
        res.writeHead(200, {
          "Content-Type": type,
          "Cache-Control": "public, max-age=86400",
        });
        return res.end(Buffer.from(await image.arrayBuffer()));
      }
      if (path.startsWith("api/")) {
        const id = url.searchParams.get("id") || "";
        if (path === "api/search" && (!id.trim() || id.length > 120)) {
          return res.writeHead(400).end();
        }
        const result = await (live ? liveApi : demoApi)(path.slice(4), id);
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
