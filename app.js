function pref(k, v) {
  try {
    if (v !== undefined) localStorage.setItem(k, v);
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
$("lang").value = pref("language") || "th";
const T = (s) => s.split("|")[["th", "ja", "en"].indexOf($("lang").value)];
const foodName = (a) =>
  a["name_" + $("lang").value] || a.name_en || a.name_th || a.name_ja || "—";
const fmt = (v, u) =>
  valid(v) ? "≈ " + Number(v.toFixed(u === " kcal" ? 0 : 1)) + u : "—";
function node(parent, tag, str, cls = "") {
  const e = document.createElement(tag);
  e.textContent = str;
  e.className = cls;
  parent.append(e);
  return e;
}
function nutrients(parent, a) {
  parent.replaceChildren();
  [
    T("โปรตีน|たんぱく質|Protein"),
    T("คาร์บ|炭水化物|Carbs"),
    T("ไขมัน|脂質|Fat"),
  ].forEach((label, i) =>
    node(node(parent, "div", label), "strong", fmt(a[keys[i + 1]], " g")),
  );
}
let meal = null,
  after = false,
  manual = false,
  run = 0,
  faceStream,
  raf,
  rhythm;
function render() {
  const root = $("results");
  root.replaceChildren();
  $("eatStart").hidden =
    !ai.length || (!after && !ai.some((a) => valid(a.estimated_kcal)));
  $("eatStart").textContent = after
    ? T("ตรวจยอดหลังมื้อ|残量を確認|Review leftovers")
    : $("enable").checked
      ? T("เริ่ม Eating Coach|コーチ開始|Start Eating Coach")
      : T("ตรวจและบันทึกมื้อ|食事を確認|Review meal");
  for (const a of ai) {
    const card = node(root, "article", "", "card");
    node(card, "h3", foodName(a) + " · " + fmt(a.estimated_grams, " g"));
    node(card, "h2", fmt(a.estimated_kcal, " kcal"));
    nutrients(node(card, "div", "", "metrics"), a);
    if (a.notes) node(card, "small", a.notes);
  }
}
function shut() {
  run++;
  cancelAnimationFrame(raf);
  faceStream?.getTracks().forEach((t) => t.stop());
  faceStream = null;
  $("faceVideo").srcObject = null;
  $("live").hidden = true;
}
function home() {
  shut();
  stop();
  after = false;
  meal = null;
  $("coach").hidden = $("other").hidden = $("back").hidden = true;
  $("scan").hidden = $("choice").hidden = false;
  $("title").textContent = T("สแกนอาหาร|食事をスキャン|Scan your meal");
  msg(
    T(
      "วางทุกจานให้อยู่ในกรอบเดียวกัน|すべての料理を画面に収めてください|Fit all your dishes in the frame.",
    ),
  );
}
function update() {
  const a = totals(meal.items, meal.f);
  $("intake").textContent =
    fmt(a.estimated_kcal, " kcal") + " · " + fmt(a.estimated_grams, " g");
  nutrients($("eatingMacros"), a);
  meal.f.forEach((f, i) => {
    $("f" + i).value = Math.round(f * 100);
    $("v" + i).textContent = " " + Math.round(f * 100) + "%";
  });
}
function review(note) {
  $("scan").hidden = true;
  $("coach").hidden = false;
  $("basis").textContent = note;
  $("mealInfo").textContent =
    meal.items.map(foodName).join(" + ") +
    " · " +
    fmt(
      totals(
        meal.items,
        meal.items.map(() => 1),
      ).estimated_kcal,
      " kcal",
    );
  $("portions").replaceChildren();
  meal.items.forEach((a, i) => {
    const l = node(
      $("portions"),
      "label",
      foodName(a) + " · " + fmt(a.estimated_kcal, " kcal"),
    );
    node(l, "b", "").id = "v" + i;
    const el = node(l, "input", "");
    el.type = "range";
    el.id = "f" + i;
    el.min = 0;
    el.max = 100;
    el.oninput = () => {
      manual = true;
      meal.f[i] = +el.value / 100;
      $("basis").textContent = T(
        "สัดส่วนที่กิน · ปรับเอง|食べた割合・手動|Consumed · manual",
      );
      update();
    };
  });
  update();
  scrollTo(0, 0);
}
$("eatStart").onclick = async () => {
  if (!ai.length) return;
  const items = after ? ai.slice() : ai.filter((a) => valid(a.estimated_kcal));
  if (
    !after &&
    items.length !== ai.length &&
    !confirm(
      T(
        "ข้ามจานที่ไม่มีข้อมูลพลังงานหรือไม่|熱量不明の料理を除外しますか|Skip dishes with unknown calories?",
      ),
    )
  )
    return;
  stop();
  if (after) {
    const { matched, result } = reconcile(
      meal.items,
      items,
      (a) => (a.name_en || a.name_th || a.name_ja || "").trim().toLowerCase(),
      meal.f,
    );
    meal.f = result;
    after = false;
    manual = true;
    review(
      T("ปรับจากน้ำหนักที่เหลือ|残量で調整|Adjusted by leftover weight") +
        " " +
        matched.length +
        "/" +
        result.length +
        " · " +
        (matched.map((i) => foodName(meal.items[i])).join(", ") || "—") +
        " · " +
        T(
          "จานที่จับคู่ไม่ได้คงค่าเดิม|不一致は前の値を維持|Unmatched portions unchanged",
        ),
    );
    return;
  }
  const use = $("enable").checked;
  meal = { items, f: items.map(() => (use ? 0 : 1)) };
  manual = !use;
  rhythm = new Rhythm();
  review(
    use
      ? T(
          "ประมาณ 15 กรัมต่อคำ แบ่งตามน้ำหนักทุกจาน|1口15gと仮定し重量で配分|Assumes 15 g per bite across dishes by weight",
        )
      : T("สัดส่วนที่กิน · ปรับได้|食べた割合を調整|Adjust portion eaten"),
  );
  if (use) {
    const id = ++run;
    $("live").hidden = false;
    $("chews").textContent = $("bites").textContent = "0";
    $("elapsed").textContent = "0:00";
    $("faceStatus").textContent = T(
      "กำลังเตรียมกล้องและโมเดล…|準備中…|Preparing tracking…",
    );
    try {
      const coach = await import("./coach.js");
      if (id !== run) return;
      await coach.start(id);
    } catch {
      if (id === run) {
        shut();
        $("basis").textContent = T(
          "เปิดระบบติดตามไม่ได้ กรุณาปรับเอง|追跡できません。手動で調整|Tracking unavailable. Adjust manually.",
        );
      }
    }
  }
};
$("pause").onclick = shut;
$("left").onclick = () => {
  shut();
  after = true;
  $("coach").hidden = $("choice").hidden = true;
  $("scan").hidden = $("back").hidden = false;
  $("title").textContent = T("อาหารที่เหลือ|食べ残し|Leftovers");
  msg(
    T(
      "เล็งกล้องไปที่อาหารที่เหลือเท่านั้น|残った料理だけを映してください|Frame only the remaining food.",
    ),
  );
  scrollTo(0, 0);
  start();
};
$("back").onclick = () => {
  stop();
  after = false;
  review(T("ตรวจสัดส่วนที่กิน|食べた割合|Review portions"));
};
$("cancelEat").onclick = home;
function logs() {
  return JSON.parse(localStorage.getItem("bodiLogs") || "[]");
}
$("finishEat").onclick = () => {
  if (!meal) return;
  const a = totals(meal.items, meal.f);
  if (
    !confirm(
      T("บันทึกค่าประมาณ |推定値を保存 |Save estimate ") +
        fmt(a.estimated_kcal, " kcal") +
        "?",
    )
  )
    return;
  try {
    const l = logs();
    l.push({
      ...a,
      kcal: Math.round(a.estimated_kcal),
      name: meal.items.map(foodName).join(" + "),
      date: new Date().toISOString(),
      portions: meal.f,
      bites: rhythm.bites,
      chews: rhythm.chews,
    });
    localStorage.setItem("bodiLogs", JSON.stringify(l));
  } catch {
    alert(T("บันทึกไม่ได้|保存できません|Save failed"));
    return;
  }
  document.querySelector("[data-tab=Journal]").click();
};
document.querySelectorAll("nav button").forEach(
  (b) =>
    (b.onclick = () => {
      home();
      document.querySelector("nav .active").classList.remove("active");
      b.classList.add("active");
      if (b.dataset.tab === "Scan") return;
      $("scan").hidden = true;
      const root = $("other");
      root.hidden = false;
      root.replaceChildren();
      node(root, "h1", b.textContent);
      try {
        let l = logs();
        if (b.dataset.tab === "Today")
          l = l.filter(
            (x) =>
              new Date(x.date).toDateString() === new Date().toDateString(),
          );
        node(
          root,
          "h2",
          fmt(
            l.reduce((s, x) => s + Number(x.kcal), 0),
            " kcal",
          ),
        );
        for (const x of l.reverse()) {
          const c = node(
            root,
            "div",
            x.name + " · " + fmt(x.kcal, " kcal"),
            "card",
          );
          node(c, "p", new Date(x.date).toLocaleString($("lang").value));
          nutrients(node(c, "div", "", "metrics"), x);
        }
      } catch {
        node(root, "p", "—");
      }
    }),
);
$("lang").onchange = () => {
  pref("language", $("lang").value);
  location.reload();
};
document.documentElement.lang = $("lang").value;
document
  .querySelectorAll("[data-t]")
  .forEach((e) => (e.textContent = T(e.dataset.t)));
document.body.classList.toggle("light", pref("theme") === "light");
$("theme").onclick = () =>
  pref("theme", document.body.classList.toggle("light") ? "light" : "dark");
$("enable").checked = pref("enable") === "true";
$("enable").onchange = () => {
  pref("enable", String($("enable").checked));
  render();
};
$("forget").onclick = () => {
  stop();
  token = $("token").value = "";
  try {
    sessionStorage.removeItem("bodiTestToken");
  } catch {}
  authState();
};
$("start").onclick = start;
$("stop").onclick = stop;
$("again").onclick = () => {
  if (calls >= LIMIT) return status("8 / 8 · LIMIT");
  if (!active || busy) return;
  if (blocked && failures < 3) {
    stop();
    msg(
      T(
        "ตรวจรหัสหรือโควตา แล้วเปิดกล้องอีกครั้ง|コードと利用上限を確認してください|Check your code or quota, then reopen the camera.",
      ),
    );
    return;
  }
  msg(
    T("กำลังรอภาพนิ่งเพื่อวิเคราะห์ใหม่…|再解析の準備中…|Waiting for a steady frame…"),
  );
  if (failures >= 3) {
    blocked = false;
    failures = 0;
  }
  force = true;
};
function suspend() {
  stop();
  shut();
}
addEventListener("pagehide", suspend);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) suspend();
});
authState();
home();
