const $ = id => document.getElementById(id);
const grid = $('grid'), msg = $('msg'), title = $('title');
const audio = $('audio'), player = $('player'), playBtn = $('play'), bar = $('bar');
const spotifyPanel = $('spotifyPanel');

let list = [];      // morceaux affichés
let current = null; // morceau en lecture
let view = 'trends';

/* Favoris gardés dans le navigateur */
function loadFavs() { try { return JSON.parse(localStorage.getItem('dhs-favs')) || []; } catch (e) { return []; } }
function saveFavs(f) { try { localStorage.setItem('dhs-favs', JSON.stringify(f)); } catch (e) {} }
let favs = loadFavs();
const isFav = id => favs.some(t => t.id === id);

/* Deezer demande JSONP pour être appelé depuis un navigateur */
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = 'dz' + Date.now() + Math.floor(Math.random() * 1e4);
    const s = document.createElement('script');
    const end = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { end(); reject(new Error('timeout')); }, 8000);
    window[cb] = d => { end(); resolve(d); };
    s.onerror = () => { end(); reject(new Error('erreur')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'output=jsonp&callback=' + cb;
    document.head.appendChild(s);
  });
}

const simplify = t => ({
  id: t.id, title: t.title, artist: t.artist.name,
  cover: t.album.cover_medium, preview: t.preview
});

async function load(url, heading) {
  spotifyPanel.hidden = true;
  title.textContent = heading;
  msg.textContent = 'Chargement…';
  grid.replaceChildren();
  try {
    const data = await jsonp(url);
    list = (data.data || []).filter(t => t.preview).map(simplify);
    msg.textContent = list.length ? '' : 'Aucun résultat.';
    render();
  } catch (e) {
    msg.textContent = 'Impossible de joindre Deezer pour le moment. Réessaie dans un instant.';
  }
}

function render() {
  grid.replaceChildren();
  list.forEach(t => {
    const card = document.createElement('div');
    card.className = 'card' + (current && current.id === t.id ? ' now' : '');

    const open = document.createElement('button');
    open.className = 'card';
    open.style.cssText = 'all:unset;display:block;cursor:pointer;width:100%';
    open.setAttribute('aria-label', 'Écouter ' + t.title);
    const img = document.createElement('img'); img.src = t.cover; img.alt = ''; img.loading = 'lazy';
    const name = document.createElement('strong'); name.textContent = t.title;
    const who = document.createElement('span'); who.textContent = t.artist;
    open.append(img, name, who);
    open.addEventListener('click', () => play(t));

    const fav = document.createElement('button');
    fav.className = 'fav' + (isFav(t.id) ? ' on' : '');
    fav.textContent = isFav(t.id) ? '♥' : '♡';
    fav.setAttribute('aria-label', 'Ajouter aux favoris');
    fav.addEventListener('click', () => toggleFav(t));

    card.append(open, fav);
    grid.appendChild(card);
  });
}

function toggleFav(t) {
  favs = isFav(t.id) ? favs.filter(f => f.id !== t.id) : [...favs, t];
  saveFavs(favs);
  if (view === 'favs') showFavs(); else render();
}

function play(t) {
  current = t;
  audio.src = t.preview;
  audio.play().catch(() => {});
  player.hidden = false;
  $('pcover').src = t.cover;
  $('ptitle').textContent = t.title;
  $('partist').textContent = t.artist;
  render();
}

playBtn.addEventListener('click', () => { audio.paused ? audio.play() : audio.pause(); });
audio.addEventListener('play', () => playBtn.textContent = '❚❚');
audio.addEventListener('pause', () => playBtn.textContent = '▶');
audio.addEventListener('timeupdate', () => { if (audio.duration) bar.value = audio.currentTime / audio.duration * 100; });
bar.addEventListener('input', () => { if (audio.duration) audio.currentTime = bar.value / 100 * audio.duration; });
audio.addEventListener('ended', () => {
  const i = list.findIndex(t => current && t.id === current.id);
  if (i >= 0 && list[i + 1]) play(list[i + 1]);
});

function showFavs() {
  spotifyPanel.hidden = true;
  title.textContent = 'Tes favoris';
  list = favs;
  msg.textContent = list.length ? '' : 'Pas encore de favori. Appuie sur le cœur d’un morceau pour l’ajouter.';
  render();
}

function setView(v) {
  view = v;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'trends') load('https://api.deezer.com/chart/0/tracks?limit=30', 'Tendances du moment');
  else if (v === 'favs') showFavs();
  else if (v === 'spotify') {
    audio.pause(); player.hidden = true; list = []; grid.replaceChildren();
    spotifyPanel.hidden = false;
    title.textContent = 'Spotify — lecteur officiel';
    msg.textContent = 'Colle un lien Spotify pour charger le lecteur.';
  }
  else {
    spotifyPanel.hidden = true;
    title.textContent = 'Publier un son';
    list = []; grid.replaceChildren();
    msg.textContent = 'Bientôt : crée ton compte artiste, envoie tes morceaux et ouvre ta page pro.';
  }
}

document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
$('search').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (!q) return;
  view = 'search';
  document.querySelectorAll('.tab').forEach(b => b.classList.remove('on'));
  load('https://api.deezer.com/search?limit=30&q=' + encodeURIComponent(q), 'Résultats pour « ' + q + ' »');
});

$('spotifyForm').addEventListener('submit', e => {
  e.preventDefault();
  const raw = $('spotifyUrl').value.trim();
  const match = raw.match(/^https?:\/\/open\.spotify\.com\/(track|album|playlist|artist)\/([A-Za-z0-9]+)/i);
  if (!match) { $('spotifyMsg').textContent = 'Lien Spotify non reconnu.'; $('spotifyEmbed').replaceChildren(); return; }
  const type = match[1].toLowerCase(), id = match[2];
  const cleanUrl = 'https://open.spotify.com/' + type + '/' + id;
  const frame = document.createElement('iframe');
  frame.title = 'Lecteur Spotify'; frame.src = 'https://open.spotify.com/embed/' + type + '/' + id + '?utm_source=generator&theme=0';
  frame.width = '100%'; frame.height = type === 'track' ? '152' : '352'; frame.style.border = '0';
  frame.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  frame.loading = 'lazy'; frame.setAttribute('allowfullscreen', '');
  $('spotifyEmbed').replaceChildren(frame); $('spotifyOpen').href = cleanUrl;
  $('spotifyMsg').textContent = 'Lecteur Spotify chargé. La lecture disponible et sa durée sont déterminées par Spotify.';
});

setView('trends');
