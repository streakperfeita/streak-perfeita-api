// Helpers compartilhados (handlers do PocketBase rodam isolados: require dentro de cada um).
// Fase 4: fila completa (dono + moderador + pública) no formato que o site usa.
module.exports = {
  sha256hex: (s) => $security.sha256(s),
  slug: (nome) => String(nome || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]/g, "").slice(0, 24),
  filaDoUsuario: (username) => {
    const filas = $app.findRecordsByFilter("fila_filas", "username = {:u}", "", 1, 0,
      { u: module.exports.slug(username) });
    if (filas.length) return filas[0];
    const alvo = module.exports.slug(username);
    const users = $app.findRecordsByFilter("users", "username ~ {:u}", "", 20, 0, { u: alvo })
      .filter((x) => module.exports.slug(x.get("username")) === alvo);
    if (!users.length) return null;
    const f2 = $app.findRecordsByFilter("fila_filas", "dono = {:d}", "", 1, 0, { d: users[0].id });
    return f2.length ? f2[0] : null;
  },
  filaDoDono: (userId) => {
    const filas = $app.findRecordsByFilter("fila_filas", "dono = {:d}", "", 1, 0, { d: userId });
    return filas.length ? filas[0] : null;
  },
  filaPorToken: (token) => {
    if (!token || String(token).length < 16) return null;
    const filas = $app.findRecordsByFilter("fila_filas", "token_mod_hash = {:h}", "", 1, 0,
      { h: $security.sha256(String(token)) });
    return filas.length ? filas[0] : null;
  },
  pedidos: (fila, completo) => {
    const recs = $app.findRecordsByFilter("fila_pedidos",
      "fila = {:f} && concluido != true", "-prioridade,created", 200, 0, { f: fila.id });
    const out = [];
    for (const p of recs) {
      const item = { id: p.id, quem: p.get("quem") || p.get("quem_pediu"),
        lado: p.get("lado") || "K", personagem: p.get("personagem"),
        personagem_idx: p.get("personagem_idx") || 0, perks: p.get("perks") || [],
        total: p.get("total") || p.get("partidas_total") || 1,
        jogadas: p.get("jogadas") || p.get("partidas_jogadas") || 0,
        sorteio: p.get("sorteio") || null };
      if (completo) {
        const v = p.get("valor");
        item.valor = v > 0 ? v : null;
        item.prioridade = !!p.get("prioridade");
      }
      out.push(item);
    }
    return out;
  },
  filaJSON: (fila, completo) => ({ username: fila.get("username") || "",
    pausada: !!fila.get("pausada"), formato: fila.get("formato") || "carta",
    pedidos: module.exports.pedidos(fila, completo) }),
  adicionarPedido: (fila, body) => {
    const total = Math.max(1, Math.min(999, parseInt(body.p_total || body.partidas_total, 10) || 1));
    const quem = String(body.p_quem || body.quem_pediu || "").trim().slice(0, 40);
    const jog = Math.max(0, Math.min(total - 1, parseInt(body.p_jogadas || body.partidas_jogadas, 10) || 0));
    const rec = new Record($app.findCollectionByNameOrId("fila_pedidos"));
    rec.set("fila", fila.id);
    rec.set("quem", quem); rec.set("quem_pediu", quem);
    rec.set("lado", body.p_lado === "S" ? "S" : "K");
    rec.set("personagem", String(body.p_personagem || body.personagem || "").trim().slice(0, 60));
    rec.set("personagem_idx", Math.max(0, Math.min(199, parseInt(body.p_personagem_idx, 10) || 0)));
    const perks = body.p_perks || body.perks;
    rec.set("perks", Array.isArray(perks) ? perks.slice(0, 4) : []);
    rec.set("total", total); rec.set("partidas_total", total);
    rec.set("jogadas", jog); rec.set("partidas_jogadas", jog);
    rec.set("valor", body.p_valor != null ? Number(body.p_valor) || 0 : 0);
    rec.set("valor_centavos", body.p_valor != null ? Math.round(Number(body.p_valor) * 100) || 0 : 0);
    rec.set("prioridade", !!body.p_prioridade);
    const sorteio = body.p_sorteio || body.sorteio;
    rec.set("sorteio", ["killer", "build", "ambos"].includes(sorteio) ? sorteio : null);
    rec.set("concluido", false);
    $app.save(rec);
    return rec;
  },
  joguei: (fila, id) => {
    let rec;
    try { rec = $app.findRecordById("fila_pedidos", String(id || "")); } catch (err) { return null; }
    if (!rec || rec.get("fila") !== fila.id || rec.get("concluido")) return null;
    const total = rec.get("total") || rec.get("partidas_total") || 1;
    const jog = Math.min(total, (rec.get("jogadas") || rec.get("partidas_jogadas") || 0) + 1);
    rec.set("jogadas", jog); rec.set("partidas_jogadas", jog);
    rec.set("concluido", jog >= total);
    $app.save(rec);
    return rec;
  },
  remover: (fila, id) => {
    let rec;
    try { rec = $app.findRecordById("fila_pedidos", String(id || "")); } catch (err) { return false; }
    if (!rec || rec.get("fila") !== fila.id) return false;
    $app.delete(rec);
    return true;
  },
  limpar: (fila) => {
    const recs = $app.findRecordsByFilter("fila_pedidos",
      "fila = {:f} && concluido != true", "", 500, 0, { f: fila.id });
    for (const r of recs) $app.delete(r);
    return true;
  },
  broadcastAtivo: (username) => {
    // slug da URL é minúsculo; username da conta pode ter maiúscula
    const alvo = module.exports.slug(username);
    const users = $app.findRecordsByFilter("users", "username ~ {:u}", "", 20, 0, { u: alvo })
      .filter((x) => module.exports.slug(x.get("username")) === alvo);
    if (!users.length) return false;
    const u = users[0], ate = u.get("broadcast_until");
    return u.get("role") === "owner" || (!!ate && new Date(ate) > new Date());
  },
};

// travas (handlers são isolados: tudo que eles usam mora aqui)
module.exports.ehMod = (auth) => auth &&
  (auth.get("role") === "moderator" || auth.get("role") === "owner");
module.exports.travaSettings = (e) => {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new ForbiddenError("precisa estar logado");
  if (e.auth.get("role") === "owner") return;
  const chave = String(e.record.get("key") || e.record.get("chave") || "");
  const meu = module.exports.slug(e.auth.get("username"));
  const permitida = chave === "overlay:" + meu || chave === "ref:" + meu ||
    (chave === "parceiro:" + meu && e.auth.get("role") === "partner");
  if (!permitida) throw new ForbiddenError("essa configuração só o dono do site altera");
};
module.exports.travaCard = (e) => {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new ForbiddenError("precisa estar logado");
  if (e.auth.get("role") === "owner") return;
  const meu = module.exports.slug(e.auth.get("username"));
  const doCard = module.exports.slug(e.record.get("username")) === meu ||
    module.exports.slug(e.record.get("slug")) === meu;
  if (e.auth.get("role") !== "partner" || !doCard) {
    throw new ForbiddenError("só o dono do site ou o próprio parceiro grava este card");
  }
};
module.exports.travaOverlay = (e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    e.record.set("dono", e.auth.id);
    e.record.set("username", module.exports.slug(e.auth.get("username")));
    if (e.record.get("state") && !e.record.get("estado")) e.record.set("estado", e.record.get("state"));
    if (e.record.get("estado") && !e.record.get("state")) e.record.set("state", e.record.get("estado"));
  }
};
