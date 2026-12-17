(() => {
  "use strict";

  let client = null;
  let pendingItemId = null;
  const options = [
    ["👍", "いいね"], ["❤️", "ハート"], ["😂", "おもしろい"], ["🔥", "すごい"], ["🎉", "おめでとう"]
  ];
  const mounted = new Set();
  const counts = new Map();
  let visitorId;

  function getVisitorId() {
    if (visitorId) return visitorId;
    try {
      const saved = localStorage.getItem("kamabe-reaction-visitor");
      if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return (visitorId = saved);
    } catch { /* storage unavailable */ }
    visitorId = crypto.randomUUID();
    try { localStorage.setItem("kamabe-reaction-visitor", visitorId); } catch { /* storage unavailable */ }
    return visitorId;
  }

  function key(type, id, emoji) { return `${type}:${id}:${emoji}`; }

  function updateMounted() {
    for (const entry of mounted) {
      if (!entry.node.isConnected) { mounted.delete(entry); continue; }
      for (const [emoji, label] of options) {
        const button = entry.buttons.get(emoji);
        const reaction = counts.get(key(entry.type, entry.id, emoji));
        const count = Number(reaction?.reaction_count) || 0;
        button.querySelector("span").textContent = String(count);
        button.classList.toggle("is-selected", !!reaction?.selected);
        button.setAttribute("aria-pressed", String(!!reaction?.selected));
        button.setAttribute("aria-label", `${label} ${count}件`);
      }
    }
  }

  async function load(itemId) {
    if (!itemId) return;
    if (!client) { pendingItemId = itemId; return; }
    const { data, error } = await client.rpc("get_item_reactions", {
      p_item_id: itemId, p_visitor_id: getVisitorId()
    });
    if (error) {
      console.warn("リアクションを読み込めませんでした", error);
      return;
    }
    for (const entry of mounted) {
      if (entry.itemId === itemId) {
        for (const [emoji] of options) counts.delete(key(entry.type, entry.id, emoji));
      }
    }
    for (const row of data || []) counts.set(key(row.target_type, row.target_id, row.emoji), row);
    updateMounted();
  }

  function setClient(sharedClient) {
    if (!sharedClient) return;
    client = sharedClient;
    for (const entry of mounted) {
      for (const button of entry.buttons.values()) button.disabled = false;
    }
    if (pendingItemId) {
      const itemId = pendingItemId;
      pendingItemId = null;
      load(itemId);
    }
  }

  function mount(type, id, itemId) {
    const node = document.createElement("div");
    node.className = `reactions reactions-${type}`;
    node.setAttribute("role", "group");
    node.setAttribute("aria-label", type === "item" ? "配布物のリアクション" : "コメントのリアクション");
    const buttons = new Map();
    const entry = { node, buttons, type, id, itemId };
    for (const [emoji, label] of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "reaction-button";
      button.textContent = `${emoji} `;
      button.append(document.createElement("span"));
      button.setAttribute("aria-label", `${label} 0件`);
      button.setAttribute("aria-pressed", "false");
      button.disabled = !client;
      button.addEventListener("click", async () => {
        if (!client) return;
        for (const control of buttons.values()) control.disabled = true;
        const { error } = await client.rpc("toggle_reaction", {
          p_target_type: type, p_target_id: id, p_emoji: emoji, p_visitor_id: getVisitorId()
        });
        if (error) {
          console.warn("リアクションを保存できませんでした", error);
          window.alert("リアクションを保存できませんでした。もう一度お試しください。");
        } else {
          await load(itemId);
        }
        for (const control of buttons.values()) control.disabled = false;
      });
      buttons.set(emoji, button);
      node.append(button);
    }
    mounted.add(entry);
    return node;
  }

  window.kamabeReactions = { mount, load, setClient };
})();
