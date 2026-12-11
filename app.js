// 주말 나들이 — 지역을 고르면 data/places.json 의 장소를 카드로 보여 줍니다.
(function () {
  "use strict";

  var regionsEl = document.getElementById("regions");
  var statusEl = document.getElementById("status");
  var cardsEl = document.getElementById("cards");
  var resultTitleEl = document.getElementById("result-title");

  var data = null;
  var selected = null;

  function showStatus(message, isError) {
    statusEl.textContent = message;
    statusEl.className = "status" + (isError ? " error" : "");
  }

  function countFor(region) {
    return data.places.filter(function (p) { return p.region === region; }).length;
  }

  function isHttpUrl(value) {
    try {
      var u = new URL(value);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch (e) {
      return false;
    }
  }

  function buildCard(place) {
    var li = document.createElement("li");
    li.className = "card";

    var h3 = document.createElement("h3");
    h3.textContent = place.name;

    var kind = document.createElement("span");
    kind.className = "kind";
    kind.textContent = place.kind;

    var desc = document.createElement("p");
    desc.className = "desc";
    desc.textContent = place.desc;

    li.append(h3, kind, desc);

    if (isHttpUrl(place.source)) {
      var a = document.createElement("a");
      a.href = place.source;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "출처 보기 · " + new URL(place.source).hostname;
      a.setAttribute("aria-label", place.name + " 출처 보기 (새 탭)");
      li.append(a);
    }
    return li;
  }

  // 버튼은 한 번만 만들고, 이후에는 선택 표시만 바꿉니다 (키보드 포커스 유지).
  function buildChips() {
    regionsEl.textContent = "";
    data.regions.forEach(function (region) {
      var n = countFor(region);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.dataset.region = region;
      btn.append(document.createTextNode(region));

      var small = document.createElement("small");
      small.textContent = n > 0 ? n + "곳" : "준비 중";
      btn.append(small);

      btn.addEventListener("click", function () { select(region); });
      regionsEl.append(btn);
    });
  }

  function updateChips() {
    Array.prototype.forEach.call(regionsEl.children, function (btn) {
      btn.setAttribute("aria-pressed", String(btn.dataset.region === selected));
    });
  }

  function renderCards() {
    cardsEl.textContent = "";

    if (!selected) {
      resultTitleEl.textContent = "갈 만한 곳";
      showStatus("위에서 지역을 골라 보세요.", false);
      return;
    }

    resultTitleEl.textContent = selected + "에서 갈 만한 곳";
    var places = data.places.filter(function (p) { return p.region === selected; });

    if (places.length === 0) {
      showStatus(selected + " 장소는 아직 준비 중이에요. 조금만 기다려 주세요!", false);
      return;
    }

    showStatus(selected + "에서 " + places.length + "곳을 찾았어요.", false);
    places.forEach(function (p) { cardsEl.append(buildCard(p)); });
  }

  function select(region) {
    selected = region;
    history.replaceState(null, "", "#" + encodeURIComponent(region));
    updateChips();
    renderCards();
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
        selected = regionFromHash();
        buildChips();
        updateChips();
        renderCards();

        // 주소의 #지역 이 바뀌면(뒤로 가기, 링크 공유 등) 화면도 따라갑니다.
        window.addEventListener("hashchange", function () {
          selected = regionFromHash();
          updateChips();
          renderCards();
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
