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

// Slug é a chave pública do overlay/perfil/fila: ele apaga ponto,
// espaço e acento e corta em 24 (joao.silva = joaosilva = "João Silva").
// Dois usernames diferentes com o mesmo slug apontam para o mesmo link,
// então slug novo precisa ser único — inclusive contra link antigo que
// ficou gravado (overlay/fila/card/time de outro dono, ex.: depois de
// a pessoa renomear a conta, o link velho continua existindo).
module.exports.slugEmUso = (alvo, meuId) => {
  if (!alvo) return false;
  for (let offset = 0; ; offset += 500) {
    const lote = $app.findRecordsByFilter("users", "username != ''", "", 500, offset, {});
    for (const u of lote) {
      if (u.id !== meuId && module.exports.slug(u.get("username")) === alvo) return true;
    }
    if (lote.length < 500) break;
  }
  const antigos = [
    ["overlay_state", "username = {:s}", "dono"],
    ["fila_filas", "username = {:s}", "dono"],
    ["partner_cards", "slug = {:s} || ref = {:s}", "parceiro"],
    ["swf_teams", "owner_username = {:s}", "dono"],
  ];
  for (const [colecao, filtro, campoDono] of antigos) {
    try {
      const recs = $app.findRecordsByFilter(colecao, filtro, "", 20, 0, { s: alvo });
      for (const r of recs) {
        if (String(r.get(campoDono) || "") !== String(meuId || "")) return true;
      }
    } catch (err) { /* coleção ausente neste ambiente não trava o cadastro */ }
  }
  return false;
};

// Valida username novo/trocado sem quebrar conta atual: username
// inalterado (ou só com outra escrita e o MESMO slug de antes) passa
// direto, mesmo se já existir colisão antiga no banco. Conta do Google
// nasce sem username e o site completa depois: nesse caminho automático
// colisão ganha sufixo em vez de erro, para o login não travar.
module.exports.travaUsername = (e, criando) => {
  if (e.hasSuperuserAuth()) return;
  const novo = String(e.record.get("username") || "").trim();
  const orig = (!criando && e.record.original) ? e.record.original() : null;
  const antigo = orig ? String(orig.get("username") || "").trim() : "";
  if (!criando && novo === antigo) return;
  if (!novo) {
    if (antigo) throw new BadRequestError(
      "Nome de usuário não pode ficar vazio — é ele que vira teu link do overlay, do perfil e da fila.");
    return; // OAuth nasce sem username; completa no primeiro login
  }
  e.record.set("username", novo);
  const alvo = module.exports.slug(novo);
  if (!criando && antigo && alvo && alvo === module.exports.slug(antigo)) return;
  const automatico = !criando && !antigo;
  if (alvo.length >= 3 && !module.exports.slugEmUso(alvo, e.record.id)) {
    // se um dia criarem users.slug + índice único, já nasce preenchido;
    // sem o campo, o set é ignorado/erro contido e nada muda
    try { e.record.set("slug", alvo); } catch (err) {}
    return;
  }
  if (!automatico) {
    throw new BadRequestError(alvo.length < 3
      ? "Esse nome fica curto demais no link do overlay, do perfil e da fila. Usa pelo menos 3 letras ou números."
      : "Esse nome gera o mesmo link de outra conta (overlay, perfil e fila). Escolhe outro nome de usuário.");
  }
  const base = alvo.length >= 3 ? alvo : (alvo + "jogador").slice(0, 24);
  for (let i = 1; i < 200; i++) {
    const suf = i === 1 ? "" : String(i);
    const candidato = base.slice(0, 24 - suf.length) + suf;
    if (candidato.length >= 3 && !module.exports.slugEmUso(candidato, e.record.id)) {
      e.record.set("username", candidato);
      try { e.record.set("slug", candidato); } catch (err) {}
      return;
    }
  }
  throw new BadRequestError(
    "Esse nome gera o mesmo link de outra conta (overlay, perfil e fila). Escolhe outro nome de usuário.");
};

// travas (handlers são isolados: tudo que eles usam mora aqui)
module.exports.ehMod = (auth) => auth &&
  (auth.get("role") === "moderator" || auth.get("role") === "owner");
module.exports.travaSettings = (e) => {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new ForbiddenError("precisa estar logado");
  if (e.auth.get("role") === "owner") return;
  const chave = String(e.record.get("key") || e.record.get("chave") || "");
  const orig = e.record.original && e.record.original();
  const chaveOrig = orig ? String(orig.get("key") || orig.get("chave") || "") : "";
  const meu = module.exports.slug(e.auth.get("username"));
  const permitida = chave === "overlay:" + meu || chave === "ref:" + meu ||
    (chave === "parceiro:" + meu && e.auth.get("role") === "partner");
  const permitidaOrig = !chaveOrig || chaveOrig === "overlay:" + meu || chaveOrig === "ref:" + meu ||
    (chaveOrig === "parceiro:" + meu && e.auth.get("role") === "partner");
  if (!permitida || !permitidaOrig) throw new ForbiddenError("essa configuração só o dono do site altera");
};
module.exports.travaCard = (e) => {
  if (e.hasSuperuserAuth()) return;
  if (!e.auth) throw new ForbiddenError("precisa estar logado");
  if (e.auth.get("role") === "owner") return;
  const meu = module.exports.slug(e.auth.get("username"));
  const doCard = module.exports.slug(e.record.get("username")) === meu ||
    module.exports.slug(e.record.get("slug")) === meu;
  const orig = e.record.original && e.record.original();
  const origDoCard = !orig || module.exports.slug(orig.get("username")) === meu ||
    module.exports.slug(orig.get("slug")) === meu;
  if (e.auth.get("role") !== "partner" || !doCard || !origDoCard) {
    throw new ForbiddenError("só o dono do site ou o próprio parceiro grava este card");
  }
};
module.exports.travaOverlay = (e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    const orig = e.record.original && e.record.original();
    if (orig && orig.get("dono") && orig.get("dono") !== e.auth.id &&
        !module.exports.ehMod(e.auth)) {
      throw new ForbiddenError("só o dono deste overlay altera o estado dele");
    }
    e.record.set("dono", e.auth.id);
    e.record.set("username", module.exports.slug(e.auth.get("username")));
    if (e.record.get("state") && !e.record.get("estado")) e.record.set("estado", e.record.get("state"));
    if (e.record.get("estado") && !e.record.get("state")) e.record.set("state", e.record.get("estado"));
  }
};

/* privacidade: handlers rodam isolados, então tudo mora aqui */
module.exports.authEnrich = (e) => {
  const ri = e.requestInfo;
  return (ri && ri.auth) || null;
};
module.exports.ehDonoAuth = (auth) => !!auth && auth.get("role") === "owner";
module.exports.enrichUsers = (e) => {
  const auth = module.exports.authEnrich(e);
  const rec = e.record;
  const ate = rec.get("premium_until") ? new Date(rec.get("premium_until")).getTime() : 0;
  rec.withCustomData(true);
  rec.set("premium_ativo", rec.get("role") === "owner" || rec.get("role") === "partner" || ate > Date.now());
  const podeDetalhe = module.exports.ehDonoAuth(auth) || (auth && auth.id === rec.id);
  if (!podeDetalhe) {
    rec.hide("premium_until", "broadcast_until", "premium_plan",
             "referred_by", "partner_code", "comissao_pct", "can_post_promo");
  }
};
module.exports.enrichPartnerCards = (e) => {
  const auth = module.exports.authEnrich(e);
  const rec = e.record;
  const slug = module.exports.slug;
  const meuCard = auth && (rec.get("parceiro") === auth.id ||
    slug(rec.get("username")) === slug(auth.get("username")) ||
    slug(rec.get("slug")) === slug(auth.get("partner_code")));
  if (!module.exports.ehDonoAuth(auth) && !meuCard) rec.hide("comissao_pct");
};
module.exports.enrichSiteSettings = (e) => {
  const auth = module.exports.authEnrich(e);
  if (module.exports.ehDonoAuth(auth)) return;
  const rec = e.record;
  const chave = String(rec.get("key") || rec.get("chave") || "");
  if (!chave.startsWith("parceiro:") && !chave.startsWith("ref:")) return;
  const slugChave = chave.split(":").slice(1).join(":");
  const meu = auth && (slugChave === module.exports.slug(auth.get("username")) ||
                       slugChave === module.exports.slug(auth.get("partner_code")));
  if (meu) return;
  if (chave.startsWith("ref:")) { rec.set("value", {}); rec.set("valor", {}); return; }
  let valor = rec.getString("value") || rec.getString("valor");
  if (typeof valor === "string") { try { valor = JSON.parse(valor); } catch (err) { valor = {}; } }
  valor = Object.assign({}, valor || {});
  delete valor.comissaoPct;
  delete valor.comissao_pct;
  rec.set("value", valor);
  rec.set("valor", valor);
};
module.exports.enrichPremiumOrders = (e) => {
  const auth = module.exports.authEnrich(e);
  const rec = e.record;
  const parceiroDoPedido = auth && auth.get("role") === "partner" &&
    rec.get("partner_slug") &&
    (rec.get("partner_slug") === auth.get("partner_code") || rec.get("ref") === auth.get("partner_code"));
  if (!module.exports.ehDonoAuth(auth) && !parceiroDoPedido) {
    rec.hide("commission_pct", "commission_cents", "comissao_centavos",
             "commission_status", "partner_code");
  }
};
module.exports.guardaFiltroInterno = (e, colecao) => {
  if (e.hasSuperuserAuth() || module.exports.ehDonoAuth(e.auth)) return;
  const campos = {
    users: ["premium_until", "broadcast_until", "premium_plan", "referred_by", "partner_code", "comissao_pct"],
    partner_cards: ["comissao_pct"],
    site_settings: ["value"],
    premium_orders: ["commission_pct", "commission_cents", "comissao_centavos", "partner_code"],
  }[colecao] || [];
  let q = {};
  try { q = (e.requestInfo && e.requestInfo().query) || {}; } catch (err) { q = {}; }
  const texto = String(q.filter || "") + " " + String(q.sort || "");
  for (const campo of campos) {
    if (new RegExp("(^|[^A-Za-z0-9_])" + campo + "([^A-Za-z0-9_]|$)").test(texto)) {
      throw new ForbiddenError("este filtro é interno do Streak Perfeita");
    }
  }
};
module.exports.garantirPremiumAtivo = () => {
  try {
    const col = $app.findCollectionByNameOrId("users");
    if (!col.fields.getByName("premium_ativo")) {
      col.fields.add(new BoolField({ name: "premium_ativo" }));
      $app.save(col);
    }
  } catch (err) { console.log("premium_ativo: nao consegui criar o campo", String(err)); }
};
