// 주말 나들이 — 지역을 고르면 data/places.json 의 장소를 카드와 지도로 보여 줍니다.
(function () {
  "use strict";

  var KOREA_VIEW = { center: [36.3, 127.9], zoom: 7 };

  var regionsEl = document.getElementById("regions");
  var statusEl = document.getElementById("status");
  var cardsEl = document.getElementById("cards");
  var resultTitleEl = document.getElementById("result-title");
  var layoutEl = document.getElementById("layout");
  var mapWrapEl = document.getElementById("map-wrap");
  var mapEl = document.getElementById("map");
  var mapNoteEl = document.getElementById("map-note");
  var mapFailEl = document.getElementById("map-fail");
  var indoorBtn = document.getElementById("indoor-btn");

  var data = null;
  var indoorOnly = false;    // '실내만' 버튼이 켜져 있으면 true
  var selected = null;       // 선택한 지역 (없으면 null)
  var currentPlaces = [];    // 지금 카드로 보여 주는 장소들 (카드 번호 = 인덱스 + 1)
  var map = null;
  var markerLayer = null;
  var markers = [];          // currentPlaces 와 같은 순서 (좌표가 없으면 null)
  var activeIndex = -1;
  var tileFailed = false;
  var touchDevice = false;   // 휴대폰·태블릿이면 true: 한 손가락 드래그는 페이지 스크롤에 양보

  // ───── 작은 도구들 ─────
  function showStatus(message, isError) {
    statusEl.textContent = message;
    statusEl.className = "status" + (isError ? " error" : "");
  }

  function scrollBehavior() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto" : "smooth";
  }

  function isHttpUrl(value) {
    try {
      var u = new URL(value);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch (e) {
      return false;
    }
  }

  // 사진 주소는 https 주소이거나 images/ 폴더 안의 파일일 때만 씁니다 (그 밖의 값은 무시).
  function isImageSrc(value) {
    if (typeof value !== "string") return false;
    if (/^images\/[A-Za-z0-9._-]+$/.test(value)) return true;
    try { return new URL(value).protocol === "https:"; } catch (e) { return false; }
  }

  // 위키미디어 사진이면 그 사진의 설명 페이지(저작자·사용 조건)를 가리키는 주소를 돌려줍니다.
  function photoPageUrl(src) {
    var m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/(commons|ko|en)\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//.exec(src);
    if (!m) return null;
    var host = m[1] === "commons" ? "commons.wikimedia.org" : m[1] + ".wikipedia.org";
    return "https://" + host + "/wiki/File:" + m[2];
  }

  function hasCoords(p) {
    return typeof p.lat === "number" && typeof p.lng === "number" &&
      isFinite(p.lat) && isFinite(p.lng) &&
      Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  }

  // indoor 가 정확히 true 인 장소만 실내로 칩니다 (값이 없거나 애매하면 실외).
  function isIndoor(p) { return p.indoor === true; }

  // '실내만'이 켜져 있으면 실내 장소만 보여 줍니다.
  function isShown(p) { return !indoorOnly || isIndoor(p); }

  function placesOf(region) {
    return data.places.filter(function (p) { return p.region === region && isShown(p); });
  }

  function countFor(region) {
    return placesOf(region).length;
  }

  function totalFor(region) {
    return data.places.filter(function (p) { return p.region === region; }).length;
  }

  // ───── 지도 ─────
  function setNote(text) {
    mapNoteEl.textContent = tileFailed
      ? "지도 이미지를 불러오지 못했어요. 인터넷 연결을 확인해 주세요."
      : text;
  }

  function initMap() {
    if (!window.L) {
      // 지도 라이브러리를 못 불러와도 카드는 그대로 동작합니다.
      mapWrapEl.hidden = true;
      mapFailEl.hidden = false;
      layoutEl.style.gridTemplateColumns = "minmax(0, 1fr)";
      return;
    }
    // 터치 기기에서 지도가 한 손가락 드래그를 가로채면 페이지가 내려가지 않습니다.
    // 그래서 터치 기기에서는 두 손가락으로만 움직이고(확대 버튼·핀치 가능), 마우스는 그대로 드래그합니다.
    touchDevice = L.Browser.mobile ||
      (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    map = L.map(mapEl, { scrollWheelZoom: false, dragging: !touchDevice })
      .setView(KOREA_VIEW.center, KOREA_VIEW.zoom);

    var tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    tiles.on("tileerror", function () {
      if (!tileFailed) { tileFailed = true; setNote(""); }
    });
    tiles.on("tileload", function () {
      if (tileFailed) { tileFailed = false; renderMapNote(); }
    });

    markerLayer = L.layerGroup().addTo(map);
  }

  // label 이 "" 이면 작은 점, 숫자면 번호 핀 (카드 번호와 같은 모양)
  function pinIcon(label) {
    return L.divIcon({
      className: "pin" + (label === "" ? " pin-dot" : ""),
      html: "<span>" + label + "</span>",
      iconSize: label === "" ? [16, 16] : [34, 34],
      iconAnchor: label === "" ? [8, 8] : [17, 17]
    });
  }

  function popupContent(place) {
    var box = document.createElement("div");
    var name = document.createElement("strong");
    name.textContent = place.name;
    var kind = document.createElement("span");
    kind.textContent = " · " + place.kind;
    box.append(name, kind);
    return box;
  }

  function renderMapNote() {
    if (!map) return;
    var hint = touchDevice ? " 지도는 두 손가락으로 움직이고 확대해요." : "";
    if (!selected) {
      setNote("점을 누르면 그 지역의 장소를 볼 수 있어요. 핀 위치는 대략적인 위치예요." + hint);
      return;
    }
    if (currentPlaces.length === 0) { setNote(""); return; }
    var missing = currentPlaces.some(function (p) { return !hasCoords(p); });
    setNote("핀 번호는 카드 번호와 같아요. 핀 위치는 대략적인 위치예요." +
      (missing ? " 일부 장소는 아직 위치 정보가 없어요." : "") + hint);
  }

  function renderMap() {
    if (!map) return;
    markerLayer.clearLayers();
    markers = [];
    activeIndex = -1;
    var points = [];

    if (!selected) {
      // 지역을 고르기 전: 모든 장소를 작은 점으로 보여 주고, 누르면 그 지역으로 이동
      data.places.forEach(function (p) {
        if (!hasCoords(p) || !isShown(p)) return;
        var m = L.marker([p.lat, p.lng], { icon: pinIcon(""), title: p.name, alt: p.name });
        m.on("click", function () { select(p.region, p.name); });
        m.addTo(markerLayer);
        points.push([p.lat, p.lng]);
      });
    } else {
      currentPlaces.forEach(function (p, i) {
        if (!hasCoords(p)) { markers.push(null); return; }
        var m = L.marker([p.lat, p.lng], { icon: pinIcon(String(i + 1)), title: p.name, alt: p.name });
        m.bindPopup(popupContent(p));
        m.on("click", function () { setActive(i, false); });
        m.addTo(markerLayer);
        markers.push(m);
        points.push([p.lat, p.lng]);
      });
    }

    if (points.length > 1) {
      map.fitBounds(points, { padding: [40, 40], maxZoom: selected ? 14 : 8 });
    } else if (points.length === 1) {
      map.setView(points[0], 14);
    } else {
      map.setView(KOREA_VIEW.center, KOREA_VIEW.zoom);
    }
    renderMapNote();
  }

  // 카드와 핀을 함께 강조합니다. pan=true 면 지도가 그 핀으로 이동합니다.
  function mark(i, on) {
    var card = cardsEl.children[i];
    if (card) card.classList.toggle("is-active", on);
    var m = markers[i];
    if (m) {
      var el = m.getElement();
      if (el) el.classList.toggle("is-active", on);
      m.setZIndexOffset(on ? 1000 : 0);
    }
  }

  function setActive(i, pan) {
    if (activeIndex >= 0) mark(activeIndex, false);
    activeIndex = i;
    if (i < 0) return;
    mark(i, true);

    var m = markers[i];
    if (pan && m && map) {
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 14));
      m.openPopup();
      mapWrapEl.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
    } else if (!pan && cardsEl.children[i]) {
      cardsEl.children[i].scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
    }
  }

  // ───── 카드 ─────
  function buildCard(place, index) {
    var li = document.createElement("li");
    li.className = "card";

    var photo = null;
    var creditEl = null;     // 사진 아래 저작자 줄
    var pa = null;           // '사진 정보' 링크 (아래 카드 하단에서 만듦)
    if (isImageSrc(place.image)) {
      photo = document.createElement("div");
      photo.className = "photo";
      var img = document.createElement("img");
      img.src = place.image;
      img.alt = place.image.indexOf("images/") === 0 ? place.name + " 임시 그림" : place.name + " 사진";
      img.loading = "lazy";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      photo.append(img);

      if (typeof place.credit === "string" && place.credit.trim() !== "") {
        creditEl = document.createElement("p");
        creditEl.className = "credit";
        creditEl.textContent = "사진: " + place.credit;
      }

      // 사진을 못 불러오면 사진·저작자 줄·'사진 정보' 링크를 함께 없애고 카드는 그대로 둡니다.
      img.addEventListener("error", function () {
        photo.remove();
        if (creditEl) creditEl.remove();
        if (pa) pa.remove();
      });
    }

    var head = document.createElement("div");
    head.className = "card-head";
    var num = document.createElement("span");
    num.className = "num";
    num.setAttribute("aria-hidden", "true");
    num.textContent = String(index + 1);
    var h3 = document.createElement("h3");
    h3.textContent = place.name;
    head.append(num, h3);

    var tags = document.createElement("div");
    tags.className = "card-tags";
    var kind = document.createElement("span");
    kind.className = "kind";
    kind.textContent = place.kind;
    tags.append(kind);
    if (isIndoor(place)) {
      var inTag = document.createElement("span");
      inTag.className = "kind is-indoor";
      inTag.textContent = "실내";
      tags.append(inTag);
    }

    var desc = document.createElement("p");
    desc.className = "desc";
    desc.textContent = place.desc;

    var foot = document.createElement("div");
    foot.className = "card-foot";

    if (map && hasCoords(place)) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "map-btn";
      btn.textContent = "지도에서 보기";
      btn.setAttribute("aria-label", place.name + " 지도에서 보기");
      btn.addEventListener("click", function () { setActive(index, true); });
      foot.append(btn);
    }

    if (isHttpUrl(place.source)) {
      var a = document.createElement("a");
      a.href = place.source;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "출처 · " + new URL(place.source).hostname;
      a.setAttribute("aria-label", place.name + " 출처 보기 (새 탭)");
      foot.append(a);
    }

    var pageUrl = photo ? photoPageUrl(place.image) : null;
    if (pageUrl) {
      pa = document.createElement("a");
      pa.href = pageUrl;
      pa.target = "_blank";
      pa.rel = "noopener noreferrer";
      pa.textContent = "사진 정보";
      pa.setAttribute("aria-label", place.name + " 사진의 저작자·사용 조건 보기 (새 탭)");
      foot.append(pa);
    }

    if (photo) li.append(photo);
    if (creditEl) li.append(creditEl);
    li.append(head, tags, desc, foot);
    return li;
  }

  function renderCards() {
    cardsEl.textContent = "";
    currentPlaces = [];

    if (!selected) {
      resultTitleEl.textContent = "갈 만한 곳";
      showStatus("위에서 지역을 골라 보세요.", false);
      return;
    }

    resultTitleEl.textContent = selected + "에서 갈 만한 곳";
    currentPlaces = placesOf(selected);

    if (currentPlaces.length === 0) {
      var total = totalFor(selected);
      if (indoorOnly && total > 0) {
        showStatus(selected + "에는 실내 장소가 아직 없어요. '실내만'을 끄면 " +
          total + "곳을 볼 수 있어요.", false);
      } else {
        showStatus(selected + " 장소는 아직 준비 중이에요. 조금만 기다려 주세요!", false);
      }
      return;
    }

    showStatus(selected + "에서 " + (indoorOnly ? "실내 " : "") + currentPlaces.length + "곳을 찾았어요.", false);
    currentPlaces.forEach(function (p, i) { cardsEl.append(buildCard(p, i)); });
  }

  // ───── 지역 버튼 ─────
  // 버튼은 한 번만 만들고, 이후에는 선택 표시만 바꿉니다 (키보드 포커스 유지).
  function chipLabel(region) {
    var n = countFor(region);
    if (n > 0) return n + "곳";
    return indoorOnly && totalFor(region) > 0 ? "없음" : "준비 중";
  }

  function buildChips() {
    regionsEl.textContent = "";
    data.regions.forEach(function (region) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.dataset.region = region;
      btn.append(document.createTextNode(region));

      var small = document.createElement("small");
      small.textContent = chipLabel(region);
      btn.append(small);

      btn.addEventListener("click", function () { select(region); });
      regionsEl.append(btn);
    });
  }

  function updateChips() {
    Array.prototype.forEach.call(regionsEl.children, function (btn) {
      btn.setAttribute("aria-pressed", String(btn.dataset.region === selected));
      var small = btn.querySelector("small");
      if (small) small.textContent = chipLabel(btn.dataset.region);
    });
    indoorBtn.setAttribute("aria-pressed", String(indoorOnly));
  }

  // ───── 선택 / 주소 ─────
  function refresh() {
    updateChips();
    renderCards();
    renderMap();
  }

  function select(region, placeName) {
    selected = region;
    history.replaceState(null, "", "#" + encodeURIComponent(region));
    refresh();
    if (placeName) {
      var i = currentPlaces.findIndex(function (p) { return p.name === placeName; });
      if (i >= 0) setActive(i, true);
    }
  }

  function regionFromHash() {
    var raw = location.hash.slice(1);
    if (!raw) return null;
    try { raw = decodeURIComponent(raw); } catch (e) { return null; }
    return data.regions.indexOf(raw) >= 0 ? raw : null;
  }

  function isValid(d) {
    return d && Array.isArray(d.regions) && Array.isArray(d.places);
  }

  function start() {
    showStatus("불러오는 중…", false);
    fetch("data/places.json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        if (!isValid(json)) throw new Error("형식 오류");
        data = json;
        initMap();
        selected = regionFromHash();
        buildChips();
        refresh();

        indoorBtn.addEventListener("click", function () {
          indoorOnly = !indoorOnly;
          refresh();
        });

        // 주소의 #지역 이 바뀌면(뒤로 가기, 링크 공유 등) 화면도 따라갑니다.
        window.addEventListener("hashchange", function () {
          selected = regionFromHash();
          refresh();
        });
      })
      .catch(function () {
        showStatus(
          "장소 목록을 불러오지 못했어요. index.html 을 파일로 직접 열었다면, " +
          "폴더에서 간단한 웹 서버(예: python3 -m http.server)를 실행한 뒤 접속해 주세요.",
          true
        );
      });
  }

  start();
})();
