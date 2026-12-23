const $ = (s) => document.querySelector(s);
const main = $("main"),
  input = $("input"),
  results = $("#results"),
  modal = $("dialog");
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const urlId = encodeURIComponent;
const trailerDialog = $("#trailer-dialog");
const paths = {
  bookmark: "M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",
  left: "M15 5L8 12L15 19",
  right: "M9 5L16 12L9 19",
  play: "M5 3L21 12L5 21Z",
  trend: "M2 18L9 11L13 15L22 6M15 6H22V13",
  star: "M12 2L15 9L22 12L15 15L12 22L9 15L2 12L9 9Z",
};
function icon(name, fill = false) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="${fill ? "currentColor" : "none"}" d="${paths[name]}"/></svg>`;
}
$("#list").innerHTML = icon("bookmark") + "<span>Watchlist</span>";
async function api(route, id = "", signal) {
  const r = await fetch("/api/" + route + "?id=" + urlId(id), { signal });
  if (!r.ok) throw Error();
  return r.json();
}
let live,
  films,
  slide = 0,
  version = 0,
  searchVersion = 0,
  timer,
  storageKey,
  saved;
let known = new Map();
function saveButton(m) {
  known.set(String(m.id), m);
  const active = !!saved[m.id];
  return `<button class="save" data-save="${m.id}" aria-label="${active ? "Remove from" : "Add to"} watchlist" aria-pressed="${active}">${icon("bookmark", active)}</button>`;
}
function score(m) {
  if (live) {
    return m.audienceRating == null
      ? ""
      : `<span class="score">TMDB ★ ${m.audienceRating.toFixed(1)}/10</span>`;
  }
  if (m.score == null) return "Score unavailable";
  return `<span class="score" title="Sample critics score">🍅 ${m.score}%</span>`;
}
function meta(m) {
  const mins = parseInt(m.runtime);
  return `<div class="meta">${[m.year, mins && Math.floor(mins / 60) + "h " + (mins % 60) + "m", m.genres?.slice(0, 2).join(", "), score(m)].filter(Boolean).join("<b>·</b>")}</div>`;
}
function poster(m) {
  return m.poster
    ? `<img src="${esc(m.poster)}" alt="">`
    : '<div class="placeholder">No poster</div>';
}
function card(m) {
  const role = [m.directing && "Director", m.acting && (m.character || "Actor")]
    .filter(Boolean)
    .join(" · ");
  return `<div class="card"><a href="#movie/${m.id}">${poster(m)}<strong>${esc(m.title)}</strong></a>${saveButton(m)}<small>${esc(m.year)} ${score(m)}</small>${role ? `<small>${esc(role)}</small>` : ""}</div>`;
}
function grid(movies) {
  return '<div class="grid">' + movies.map(card).join("") + "</div>";
}
function arrows(action) {
  return ["left", "right"]
    .map(
      (dir, i) =>
        `<button aria-label="${i ? "Next" : "Previous"} ${action}" data-${action}="${i ? 1 : -1}">${icon(dir)}</button>`,
    )
    .join("");
}
function trailerButton(movie) {
  if (movie.trailer) {
    return `<button class="trailer-button" data-trailer="${esc(movie.trailer)}" data-title="${esc(movie.title)}">${icon("play")} Watch trailer</button>`;
  }
  const query = urlId(
    [movie.title, movie.year, "official trailer"].filter(Boolean).join(" "),
  );
  return `<a class="trailer-button" href="https://www.youtube.com/results?search_query=${query}" target="_blank" rel="noopener">${icon("play")} Find trailer</a>`;
}
function feature() {
  const m = films[slide];
  const bg = live
    ? m.background
    : slide
      ? "assets/" + m.id + "bg.jpg"
      : "hero.jpg";
  $("#hero").innerHTML =
    `<img class="back" alt="" src="${esc(bg)}"><div class="copy"><label>${icon("star", true)} Featured movie</label><h1>${esc(m.title)}</h1>${meta(m)}<p>${esc(m.overview)}</p><div class="actions"><a class="cta" href="#movie/${m.id}">${icon("play", true)} Where to watch</a>${trailerButton(m)}${saveButton(m)}</div></div>
 <div class="controls">${arrows("feature")}</div><div class="dots">${films
   .slice(0, 3)
   .map(
     (f, i) =>
       `<button aria-label="${esc(f.title)}" data-slide="${i}" class="${i === slide ? "on" : ""}"></button>`,
   )
   .join("")}</div>`;
}
function home() {
  const trending = live
    ? films.slice(3, 15)
    : [4, 2, 7, 6, 3, 32, 5, 1, 34, 39, 13, 35].map((i) => films[i]);
  main.innerHTML = `<section id="hero"></section><div class="heading"><h2>${icon("trend")} Trending now</h2><div class="controls">${arrows("movies")}</div></div><div class="rail">${trending.map(card).join("")}</div><h2>More to explore</h2>${grid(films.filter((m) => !trending.includes(m)))}`;
  feature();
}
function people(list) {
  return list
    .map((p) => `<a href="#person/${urlId(p.id)}">${esc(p.name)}</a>`)
    .join(", ");
}
function serviceLink(s, title) {
  if (/^https?:\/\//.test(s.link)) return s.link;
  const search = {
    Netflix: "https://www.netflix.com/search?q=",
    Prime: "https://www.amazon.com/s?k=",
    Hulu: "https://www.hulu.com/search?q=",
    Tubi: "https://tubitv.com/search/",
    Max: "https://play.hbomax.com/search?q=",
    "Paramount+": "https://www.paramountplus.com/search/?q=",
    Peacock: "https://www.peacocktv.com/watch/search?q=",
    Pluto: "https://pluto.tv/us/search?query=",
  };
  return search[s.name]
    ? search[s.name] + urlId(title)
    : "https://www.google.com/search?q=" +
        urlId(s.name + " " + title + " watch movie");
}
const providerColors = [
  [/netflix|youtube|tnt/i, "#ef424c"],
  [/\bmax\b|\bhbo\b/i, "#9381ff"],
  [/prime|paramount|directv|tbs|roku/i, "#63b1ff"],
  [/hulu|trutv/i, "#42e994"],
  [/tubi|peacock|pluto/i, "#f7da57"],
  [/disney/i, "#4fdfd2"],
  [/apple/i, "#d5dae4"],
];

function providerCard(service, title) {
  const color = providerColors.find(([pattern]) =>
    pattern.test(service.name),
  )?.[1];
  return `<a class="provider" target="_blank" rel="noopener" href="${esc(serviceLink(service, title))}" ${color ? `style="--provider-color: ${color}"` : ""}>
    <span class="provider-logo"><span aria-hidden="true">${esc(service.name.trim()[0])}</span><img src="/provider-logo?id=${urlId(service.id ?? service.name)}" alt="" hidden></span>
    <span class="provider-name">${esc(service.name)}</span><span class="provider-arrow" aria-hidden="true">↗</span>
  </a>`;
}

function showProviderLogo(image) {
  image.hidden = false;
  const card = image.closest(".provider");
  if (card.style.getPropertyValue("--provider-color")) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 10;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(image, 0, 0, 10, 10);
  const pixels = context.getImageData(0, 0, 10, 10).data;
  let strongest = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, alpha] = pixels.subarray(i, i + 4);
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);
    if (alpha < 200 || saturation <= strongest) continue;
    strongest = saturation;
    card.style.setProperty("--provider-color", `rgb(${r}, ${g}, ${b})`);
  }
}

async function detail(id, v) {
  const m = await api("movie", id);
  if (v !== version) return;
  const filmPath = (live ? "tmdb/" : "imdb/") + urlId(m.id);
  main.innerHTML = `<a class="home" href="#">‹ Discover</a><section class="detail">${poster(m)}<div><h1>${esc(m.title)}</h1>${meta(m)}<p>${esc(m.overview)}</p>Directed by ${people(m.directors)}<p>Cast &nbsp; ${people(m.cast)}</p>${trailerButton(m)}<div class="actions"><h2>Where to watch · US</h2>${saveButton(m)}</div><div id="providers">Checking availability…</div>
    <section class="letterboxd-ratings" aria-labelledby="letterboxd-heading">
      <h2 id="letterboxd-heading">Letterboxd ratings</h2>
      <iframe title="Letterboxd ratings for ${esc(m.title)}" src="https://embed.letterboxd.com/${filmPath}/embed-histogram/?noTitle=true" width="100%" height="145" loading="lazy"></iframe>
      <a href="https://letterboxd.com/${filmPath}/" target="_blank" rel="noopener">View on Letterboxd ↗</a>
    </section></div></section>`;
  try {
    const rows = await api("sources", id);
    if (v !== version) return;
    $("#providers").innerHTML =
      [false, true]
        .map((free) => {
          const links = rows
            .filter((s) => s.free === free)
            .map((s) => providerCard(s, m.title))
            .join("");
          return links
            ? "<h3>" +
                (free ? "Free with ads" : "Subscription") +
                '</h3><div class="provider-grid">' +
                links +
                "</div>"
            : "";
        })
        .join("") || "No U.S. streaming options listed.";
    for (const image of $("#providers").querySelectorAll("img")) {
      if (image.complete) {
        if (image.naturalWidth) showProviderLogo(image);
      } else {
        image.addEventListener("load", () => showProviderLogo(image), {
          once: true,
        });
      }
    }
  } catch {
    if (v === version)
      $("#providers").textContent =
        "Availability unavailable. Try again later.";
  }
}
async function person(id, v) {
  const p = await api("person", id);
  if (v !== version) return;
  const rating = live ? "audienceRating" : "score";
  const movies = p.movies.sort(
    (a, b) =>
      (b[rating] ?? -1) - (a[rating] ?? -1) ||
      Number(b.year || 0) - Number(a.year || 0),
  );
  main.innerHTML = `<a class="home" href="#">‹ Discover</a><h1>${esc(p.name)}</h1><p>${p.featuresOnly ? "Released feature films" : "Filmography"} · Highest ${live ? "TMDB audience ratings" : "sample critics scores"} first</p><div class="filters"><select aria-label="Role"><option value="">All roles</option><option value="acting">Acting</option><option value="directing">Directing</option></select><label><input type="checkbox"> Streaming now</label></div><section id="credits"></section>`;
  const available = new Map();
  let loading = false,
    failed = false;
  function render() {
    const role = $("select").value,
      only = $("[type=checkbox]").checked;
    const filtered = movies.filter(
      (m) => (!role || m[role]) && (!only || available.get(m.id)),
    );
    $("#credits").innerHTML =
      (only && loading
        ? "Checking availability…"
        : only && failed
          ? "Some availability data could not be loaded."
          : "") +
      (filtered.length ? grid(filtered) : loading ? "" : "No matching movies.");
  }
  $("select").onchange = render;
  $("[type=checkbox]").onchange = async (e) => {
    if (!e.target.checked || loading) {
      render();
      return;
    }
    loading = true;
    failed = false;
    render();
    const pending = movies.filter((m) => !available.has(m.id));
    async function worker() {
      while (pending.length && version === v && $("[type=checkbox]").checked) {
        const m = pending.shift();
        try {
          available.set(m.id, (await api("sources", m.id)).length > 0);
        } catch {
          failed = true;
          pending.length = 0;
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    loading = false;
    if (version === v) render();
  };
  render();
}
function dismissSearch() {
  searchVersion++;
  clearTimeout(timer);
  searchRequest?.abort();
  results.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}
function reset() {
  dismissSearch();
  input.value = "";
  $("#clear").textContent = "/";
  $("#clear").setAttribute("aria-label", "Focus search");
}
async function route() {
  if (trailerDialog.open) trailerDialog.close();
  const v = ++version;
  reset();
  window.scrollTo(0, 0);
  const [page, raw] = location.hash.slice(1).split("/");
  main.textContent = "Loading…";
  try {
    const id = decodeURIComponent(raw || "");
    if (page === "movie") await detail(id, v);
    else if (page === "person") await person(id, v);
    else if (page === "list")
      main.innerHTML =
        "<h2>Watchlist</h2>" +
        (Object.keys(saved).length
          ? grid(Object.values(saved))
          : "Save movies with the bookmark button.");
    else home();
  } catch {
    if (v === version)
      main.innerHTML =
        'Couldn’t load this page. <a href="#">Back to discover</a>';
  }
}
const searchOptions = $("#search-options"),
  searchStatus = $("#search-status");
const searchCache = new Map();
let searchRequest, submittedSearch;

function searchGroup(items, type, label) {
  if (!items.length) return "";
  return `<div role="group" aria-labelledby="search-${type}"><h3 id="search-${type}">${label}</h3>${items
    .map((item) => {
      const name = item.title ?? item.name;
      const subtitle = [item.year ?? item.role, item.known]
        .filter(Boolean)
        .join(" · ");
      return `<a id="match-${type}-${urlId(item.id)}" href="#${type}/${urlId(item.id)}" role="option" aria-selected="false" tabindex="-1">
      <span class="search-image">${item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy">` : icon(type === "movie" ? "play" : "star")}</span>
      <span class="search-copy"><strong>${esc(name)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</span>
    </a>`;
    })
    .join("")}</div>`;
}

function searchMessage(message, screenReaderOnly = false) {
  searchStatus.textContent = message;
  searchStatus.classList.toggle("sr-only", screenReaderOnly);
}

function queueSearch() {
  dismissSearch();
  const query = input.value.trim().replace(/\s+/g, " ");
  if (!query) return reset();
  const v = searchVersion;
  $("#clear").textContent = "×";
  $("#clear").setAttribute("aria-label", "Clear search");
  results.hidden = false;
  input.setAttribute("aria-expanded", "true");
  searchOptions.replaceChildren();
  searchMessage("Searching…");
  const key = query.toLowerCase();
  timer = setTimeout(
    async () => {
      try {
        searchRequest = new AbortController();
        const data =
          searchCache.get(key) ??
          (await api("search", query, searchRequest.signal));
        if (v !== searchVersion) return;
        searchCache.set(key, data);
        if (searchCache.size > 24)
          searchCache.delete(searchCache.keys().next().value);
        const { movies, people, peopleFirst } = data;
        const groups = [
          searchGroup(movies, "movie", "Movies"),
          searchGroup(people, "person", "People"),
        ];
        searchOptions.innerHTML = (
          peopleFirst ? groups.reverse() : groups
        ).join("");
        results.scrollTop = 0;
        const count = movies.length + people.length;
        searchMessage(
          count
            ? `${count} ${count === 1 ? "match" : "matches"}. Use the arrow keys to browse.`
            : "No matches. Check the spelling or try a shorter title or name.",
          Boolean(count),
        );
        if (submittedSearch === v) $("#search-options a")?.click();
      } catch {
        if (v === searchVersion)
          searchMessage("Search unavailable. Press Enter to retry.");
      }
    },
    searchCache.has(key) ? 0 : 180,
  );
}
input.oninput = (e) => {
  if (!e.isComposing) queueSearch();
};
input.oncompositionend = queueSearch;
input.onfocus = () => {
  if (results.hidden && input.value.trim()) queueSearch();
};
input.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape" && !results.hidden) {
    e.preventDefault();
    dismissSearch();
  }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const options = [...searchOptions.querySelectorAll("a")];
  if (results.hidden || !options.length) return;
  e.preventDefault();
  const current = options.findIndex(
    (option) => option.id === input.getAttribute("aria-activedescendant"),
  );
  const next =
    current < 0
      ? e.key === "ArrowDown"
        ? 0
        : options.length - 1
      : (current + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
        options.length;
  options[current]?.setAttribute("aria-selected", "false");
  options[next].setAttribute("aria-selected", "true");
  input.setAttribute("aria-activedescendant", options[next].id);
  options[next].scrollIntoView({ block: "nearest" });
};
$("form").onsubmit = (e) => {
  e.preventDefault();
  if (!input.value.trim()) return;
  if (
    results.hidden ||
    searchStatus.textContent.startsWith("Search unavailable")
  )
    queueSearch();
  submittedSearch = searchVersion;
  (
    document.getElementById(input.getAttribute("aria-activedescendant")) ??
    $("#search-options a")
  )?.click();
};
document.addEventListener("focusin", (e) => {
  if (!results.hidden && !e.target.closest("form")) dismissSearch();
});
$("#clear").onclick = () => {
  reset();
  input.focus();
};
document.onkeydown = (e) => {
  if (
    e.key === "/" &&
    document.activeElement !== input &&
    !modal.open &&
    !trailerDialog.open &&
    !e.isComposing &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey
  ) {
    e.preventDefault();
    input.focus();
  }
};
$("#region").onclick = () => modal.showModal();
$("#close").onclick = () => modal.close();
$("#close-trailer").onclick = () => trailerDialog.close();
trailerDialog.onclose = () => $("#trailer-player").replaceChildren();
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (e.target.closest("#results a")) reset();
  else if (!e.target.closest("form") && !results.hidden) dismissSearch();
  if (!b) return;
  const d = b.dataset;
  if (d.trailer) {
    $("#trailer-title").textContent = d.title + " trailer";
    $("#trailer-player").innerHTML =
      `<iframe title="${esc(d.title)} trailer" src="https://www.youtube-nocookie.com/embed/${urlId(d.trailer)}?autoplay=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <a href="https://www.youtube.com/watch?v=${urlId(d.trailer)}" target="_blank" rel="noopener">Open on YouTube ↗</a>`;
    trailerDialog.showModal();
  }
  if (d.save) {
    if (saved[d.save]) delete saved[d.save];
    else saved[d.save] = known.get(d.save);
    localStorage.setItem(storageKey, JSON.stringify(saved));
    if (location.hash === "#list") route();
    else
      document
        .querySelectorAll('[data-save="' + d.save + '"]')
        .forEach((el) => (el.outerHTML = saveButton(known.get(d.save))));
  }
  if (d.feature || d.slide) {
    slide = d.slide ? Number(d.slide) : (slide + Number(d.feature) + 3) % 3;
    feature();
  }
  if (d.movies)
    $(".rail").scrollBy({
      left: Number(d.movies) * ($(".rail").clientWidth + 20),
      behavior: "smooth",
    });
};
async function start() {
  const data = await api("home");
  live = data.live;
  films = data.movies;
  storageKey = "reelscout-" + live;
  saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
  $("footer").innerHTML = live
    ? 'United States · Data from <a href="https://www.watchmode.com/">Watchmode</a> and TMDB'
    : "Demo catalog · Sample scores and streaming listings · Movie information and artwork via Cinemeta and MetaHub";
  $("article").innerHTML = live
    ? '<h2>United States</h2>Subscription and free streaming availability via <a href="https://www.watchmode.com/">Watchmode</a>. <h3>Credits</h3><img width="100" alt="TMDB" src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8c0ed8a7980fe739306aac8ae7a690ac950b81c642490ab55e7e29e66e725547.svg"><p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>'
    : "<h2>US demo catalog</h2>Explore 45 movies with sample scores, streaming listings and selected credits. Service links open searches.";
  $("#region").insertAdjacentHTML("beforeend", live ? "" : "<span>Demo</span>");
  window.onhashchange = route;
  await route();
}
start().catch(
  () =>
    (main.textContent =
      "Cannot load the catalog. Check the API configuration and reload."),
);
