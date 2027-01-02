// Rotas e travas Streak Perfeita (cópia local; fase 4).
// Substituem as RPCs fila_* / broadcast_ativo e a Edge Function premium-pix.
// Token do moderador: guardado só como hash SHA-256 em fila_filas.token_mod_hash.
// As travas onRecord* fazem o papel fino do RLS: autor forçado pela sessão,
// papel/premium/comissão só o dono (ou servidor) muda, chave de settings só
// a do próprio usuário, divulgação só com liberação.


/* ---------------- RPCs (formato do site: POST /api/sp/rpc/<nome>) ---------------- */
routerAdd("POST", "/api/sp/rpc/{nome}", (e) => {
  const lib = require(`${__hooks}/lib.js`);
  const nome = e.request.pathValue("nome");
  const b = e.requestInfo().body || {};
  const precisaLogin = () => e.json(401, { erro: "precisa estar logado" });
  const tokenInvalido = () => e.json(403, { erro: "link de moderador invalido" });

  if (nome === "fila_publica") {
    const fila = lib.filaDoUsuario(b.p_username || "");
    return e.json(200, fila ? lib.filaJSON(fila, false) : null);
  }
  if (nome === "broadcast_ativo") {
    return e.json(200, lib.broadcastAtivo(b.p_username || ""));
  }
  if (nome.startsWith("fila_mod_")) {
    const fila = lib.filaPorToken(b.p_token || "");
    if (nome === "fila_mod_ler") return e.json(200, fila ? lib.filaJSON(fila, true) : null);
    if (!fila) return tokenInvalido();
    if (nome === "fila_mod_adicionar") {
      const rec = lib.adicionarPedido(fila, b);
      return e.json(200, { id: rec.id, ok: true });
    }
    if (nome === "fila_mod_joguei") {
      const rec = lib.joguei(fila, b.p_id);
      return e.json(200, rec ? { id: rec.id, jogadas: rec.get("jogadas"), concluido: !!rec.get("concluido") } : null);
    }
    if (nome === "fila_mod_remover") return e.json(200, lib.remover(fila, b.p_id));
    if (nome === "fila_mod_pausar") { fila.set("pausada", !!b.p_pausada); $app.save(fila); return e.json(200, true); }
    if (nome === "fila_mod_limpar") return e.json(200, lib.limpar(fila));
  }
  if (nome === "validar_codigo_parceiro") {
    const codigo = lib.slug(b.p_codigo || b.codigo || "");
    if (!codigo) return e.json(200, null);
    const cards = $app.findRecordsByFilter("partner_cards",
      "slug = {:c} || ref = {:c}", "", 1, 0, { c: codigo });
    const card = cards.find((c) => c.get("bio") !== "__removido__");
    if (!card) return e.json(200, null);
    return e.json(200, { slug: card.get("slug"), ref: card.get("ref") || card.get("slug"),
                         nome: card.get("nome") || card.get("username") || card.get("slug") });
  }
  if (nome === "parceiro_cadastros") {
    if (!e.auth) return precisaLogin();
    const pedido = lib.slug(b.p_ref || b.ref || "");
    const meu = lib.slug(e.auth.get("partner_code") || e.auth.get("username") || "");
    const ref = e.auth.get("role") === "owner" ? (pedido || meu) : meu;
    if (!ref || (e.auth.get("role") !== "owner" && e.auth.get("role") !== "partner"))
      return e.json(403, { erro: "só parceiro ou dono vê os cadastros do link" });
    const indicados = $app.findRecordsByFilter("users", "referred_by = {:r}", "", 5000, 0, { r: ref });
    const vistos = {};
    indicados.forEach((u) => { vistos[lib.slug(u.get("username"))] = 1; });
    try {
      const copias = $app.findRecordsByFilter("site_settings", "key ~ {:k}", "", 5000, 0, { k: "ref:" });
      copias.forEach((r) => {
        let v = r.get("value");
        if (typeof v === "string") { try { v = JSON.parse(v); } catch (err) { v = {}; } }
        if (v && lib.slug(v.ref) === ref) vistos[lib.slug(v.username || String(r.get("key")).slice(4))] = 1;
      });
    } catch (err) {}
    return e.json(200, { total: Object.keys(vistos).filter(Boolean).length });
  }
  if (nome === "marcar_indicacao") {
    if (!e.auth) return precisaLogin();
    const ref = lib.slug(b.p_ref || b.ref || "");
    if (!ref || ref === lib.slug(e.auth.get("username"))) return e.json(200, { ok: false });
    const cards = $app.findRecordsByFilter("partner_cards",
      "slug = {:c} || ref = {:c}", "", 1, 0, { c: ref });
    if (!cards.length || cards[0].get("bio") === "__removido__") return e.json(200, { ok: false });
    if (!e.auth.get("referred_by")) {
      e.auth.set("referred_by", cards[0].get("ref") || cards[0].get("slug"));
      $app.save(e.auth);
    }
    return e.json(200, { ok: true });
  }
  if (nome.startsWith("fila_dono_") || nome === "fila_gerar_token_mod" || nome === "fila_revogar_token_mod") {
    if (!e.auth) return precisaLogin();
    if (nome === "fila_dono_garantir") {
      let fila = lib.filaDoDono(e.auth.id);
      if (fila) return e.json(200, { username: fila.get("username"), pausada: !!fila.get("pausada"), formato: fila.get("formato") || "carta" });
      const base = require(`${__hooks}/lib.js`).slug(e.auth.get("username")) || "streamer";
      for (let i = 0; i < 20; i++) {
        const candidato = i === 0 ? base : base + "-" + (i + 1);
        if (lib.filaDoUsuario(candidato)) continue;
        fila = new Record($app.findCollectionByNameOrId("fila_filas"));
        fila.set("dono", e.auth.id); fila.set("username", candidato);
        fila.set("pausada", false); fila.set("formato", "carta");
        try { $app.save(fila); break; } catch (err) { fila = lib.filaDoDono(e.auth.id); if (fila) break; }
      }
      if (!fila) return e.json(500, { erro: "não consegui criar a fila" });
      return e.json(200, { username: fila.get("username"), pausada: false, formato: "carta" });
    }
    const fila = lib.filaDoDono(e.auth.id);
    if (!fila) return e.json(404, { erro: "fila ainda nao criada" });
    if (nome === "fila_dono_ler") return e.json(200, lib.filaJSON(fila, true));
    if (nome === "fila_dono_adicionar") {
      const rec = lib.adicionarPedido(fila, b);
      return e.json(200, { id: rec.id, ok: true });
    }
    if (nome === "fila_dono_joguei") {
      const rec = lib.joguei(fila, b.p_id);
      return e.json(200, rec ? { id: rec.id, jogadas: rec.get("jogadas"), concluido: !!rec.get("concluido") } : null);
    }
    if (nome === "fila_dono_remover") return e.json(200, lib.remover(fila, b.p_id));
    if (nome === "fila_dono_pausar") { fila.set("pausada", !!b.p_pausada); $app.save(fila); return e.json(200, true); }
    if (nome === "fila_dono_limpar") return e.json(200, lib.limpar(fila));
    if (nome === "fila_dono_formato") {
      if (["cantoneira","carta","faixa","integrada","rodape","dividida","icone","desafio","resgates","resgates-v"].indexOf(b.p_formato) === -1) return e.json(400, { erro: "formato invalido" });
      fila.set("formato", b.p_formato); $app.save(fila); return e.json(200, true);
    }
    if (nome === "fila_gerar_token_mod") {
      const token = $security.randomString(48);
      fila.set("token_mod_hash", $security.sha256(token));
      $app.save(fila);
      return e.json(200, token);
    }
    if (nome === "fila_revogar_token_mod") {
      fila.set("token_mod_hash", ""); $app.save(fila); return e.json(200, true);
    }
  }
  return e.json(404, { erro: "função desconhecida: " + nome });
});

/* rotas da fase 3 (compat com testes/ferramentas) */
routerAdd("GET", "/api/sp/fila-publica", (e) => {
  const lib = require(`${__hooks}/lib.js`);
  const fila = lib.filaDoUsuario(e.request.url.query().get("u") || "");
  if (!fila) return e.json(200, { pausada: false, formato: "carta", pedidos: [] });
  return e.json(200, lib.filaJSON(fila, false));
});
routerAdd("POST", "/api/sp/fila-mod/adicionar", (e) => {
  const lib = require(`${__hooks}/lib.js`);
  const body = e.requestInfo().body || {};
  const fila = lib.filaPorToken(body.token || "");
  if (!fila) return e.json(403, { erro: "Link do moderador inválido." });
  const rec = lib.adicionarPedido(fila, body);
  return e.json(200, { ok: true, id: rec.id });
});
routerAdd("GET", "/api/sp/broadcast-ativo", (e) => {
  const lib = require(`${__hooks}/lib.js`);
  return e.json(200, { ativo: lib.broadcastAtivo(e.request.url.query().get("u") || "") });
});

/* premium-pix: cobrança real no Mercado Pago.
   Token só no servidor: variável de ambiente MERCADO_PAGO_ACCESS_TOKEN
   (ou MP_ACCESS_TOKEN) no Coolify. Sem token, erro honesto — nunca
   devolve copia-e-cola de teste fingindo ser pagável.
   Dono/parceiro já tem Premium liberado: não gera cobrança.
   Pagamento confirmado na API do MP estende premium_until (ou
   broadcast_until) e grava a comissão do parceiro no pedido. */
routerAdd("POST", "/api/sp/premium-pix", (e) => {
  if (!e.auth) return e.json(401, { erro: "Entra na tua conta primeiro." });
  const body = e.requestInfo().body || {};
  const planos = { "mensal": 990, "temporada": 2290,
                   "broadcast-mensal": 990, "broadcast-temporada": 2290 };
  const token = $os.getenv("MERCADO_PAGO_ACCESS_TOKEN") || $os.getenv("MP_ACCESS_TOKEN") || "";
  const mp = (metodo, caminho, corpo, idempotencia) => {
    const headers = { "Authorization": "Bearer " + token, "Content-Type": "application/json" };
    if (idempotencia) headers["X-Idempotency-Key"] = idempotencia;
    const res = $http.send({ url: "https://api.mercadopago.com" + caminho,
      method: metodo, headers: headers,
      body: corpo ? JSON.stringify(corpo) : "" });
    return { status: res.statusCode, json: res.json || {} };
  };
  const fimTemporada = () => {
    const agora = new Date();
    if (agora.getFullYear() < 2027) return new Date(2027, 3, 1);
    const fimMes = [2, 5, 8, 11].filter((m) => m >= agora.getMonth())[0];
    return new Date(agora.getFullYear(), fimMes + 1, 1);
  };
  const liberar = (rec) => {
    if (rec.get("status") === "pago") return;
    const comprador = $app.findRecordById("users", rec.get("comprador"));
    const broadcast = rec.get("produto") === "broadcast";
    const campo = broadcast ? "broadcast_until" : "premium_until";
    const atual = comprador.get(campo) ? new Date(comprador.get(campo)).getTime() : 0;
    const ate = String(rec.get("plano")).includes("temporada")
      ? new Date(Math.max(atual, Date.now() + 30 * 864e5, fimTemporada().getTime()))
      : new Date(Math.max(Date.now(), atual) + 30 * 864e5);
    comprador.set(campo, ate.toISOString());
    if (!broadcast) comprador.set("premium_plan", rec.get("plano"));
    $app.save(comprador);
    rec.set("status", "pago");
    rec.set("paid_at", new Date().toISOString());
    rec.set("premium_until", ate.toISOString());
    if (rec.get("partner_slug")) {
      let pct = 35;
      try {
        const cards = $app.findRecordsByFilter("partner_cards",
          "slug = {:s}", "", 1, 0, { s: rec.get("partner_slug") });
        if (cards.length && cards[0].get("comissao_pct") >= 0) pct = Math.min(100, cards[0].get("comissao_pct"));
      } catch (err) {}
      rec.set("commission_pct", pct);
      rec.set("commission_cents", Math.round(rec.get("amount_cents") * pct / 100));
      rec.set("comissao_centavos", rec.get("commission_cents"));
      if (!rec.get("commission_status")) rec.set("commission_status", "pendente");
    }
    $app.save(rec);
  };

  if (body.action === "status") {
    let rec = null;
    try { rec = $app.findRecordById("premium_orders", String(body.order_id || "")); } catch (err) {}
    if (!rec || rec.get("comprador") !== e.auth.id) return e.json(404, { erro: "pedido não encontrado" });
    if (rec.get("status") !== "pago" && token) {
      try {
        const busca = mp("GET", "/v1/payments/search?external_reference=" +
          encodeURIComponent(rec.id) + "&sort=date_created&criteria=desc");
        const pagamentos = (busca.json && busca.json.results) || [];
        if (pagamentos.some((p) => p.status === "approved")) liberar(rec);
        else if (pagamentos.length && ["cancelled", "rejected"].includes(pagamentos[0].status)) {
          rec.set("status", "cancelado"); $app.save(rec);
        }
      } catch (err) { /* rede oscilou: próxima conferência tenta de novo */ }
    }
    return e.json(200, { status: rec.get("status") || "pendente" });
  }

  const papel = e.auth.get("role");
  if (papel === "owner" || papel === "partner")
    return e.json(403, { erro: "Premium já liberado na tua conta — não precisa gerar cobrança." });
  const plano = body.plan || body.plano;
  if (!planos[plano]) return e.json(400, { erro: "Plano inválido." });
  if (!token)
    return e.json(503, { erro: "A cobrança Pix ainda não está configurada no servidor. Nada foi cobrado — tenta mais tarde ou abre um ticket." });
  const broadcast = plano.startsWith("broadcast") || body.produto === "broadcast";
  const ref = require(`${__hooks}/lib.js`).slug(body.ref || "");
  let parceiro = null;
  if (ref) {
    const cards = $app.findRecordsByFilter("partner_cards",
      "slug = {:r} || ref = {:r}", "", 1, 0, { r: ref });
    if (cards.length && cards[0].get("bio") !== "__removido__") parceiro = cards[0];
  }
  const rec = new Record($app.findCollectionByNameOrId("premium_orders"));
  rec.set("comprador", e.auth.id);
  rec.set("user_id_texto", e.auth.id);
  rec.set("username", e.auth.get("username") || "");
  rec.set("produto", broadcast ? "broadcast" : "premium");
  rec.set("product", broadcast ? "broadcast" : "premium");
  rec.set("plano", plano); rec.set("plan", plano);
  rec.set("valor_centavos", planos[plano]); rec.set("amount_cents", planos[plano]);
  rec.set("partner_code", parceiro ? (parceiro.get("ref") || parceiro.get("slug")) : "");
  rec.set("partner_slug", parceiro ? parceiro.get("slug") : "");
  rec.set("ref", parceiro ? (parceiro.get("ref") || parceiro.get("slug")) : "");
  rec.set("status", "pendente");
  rec.set("commission_status", parceiro ? "pendente" : "");
  $app.save(rec);

  const expira = new Date(Date.now() + 30 * 60000);
  let pagamento;
  try {
    pagamento = mp("POST", "/v1/payments", {
      transaction_amount: planos[plano] / 100,
      description: broadcast ? "Streak Perfeita — Broadcast" : "Streak Perfeita — Premium",
      payment_method_id: "pix",
      external_reference: rec.id,
      date_of_expiration: expira.toISOString(),
      payer: { email: e.auth.email() }
    }, rec.id);
  } catch (err) { pagamento = { status: 0, json: {} }; }
  const dados = pagamento.json && pagamento.json.point_of_interaction &&
    pagamento.json.point_of_interaction.transaction_data;
  if (pagamento.status >= 300 || !dados || !dados.qr_code) {
    rec.set("status", "cancelado"); $app.save(rec);
    return e.json(502, { erro: "O Mercado Pago não gerou o Pix agora. Nada foi cobrado — tenta de novo em instantes." });
  }
  return e.json(200, { ok: true, order_id: rec.id,
    amount_cents: planos[plano], valor_centavos: planos[plano],
    partner_nome: parceiro ? parceiro.get("nome") : "",
    pix_copia_cola: dados.qr_code,
    pix_qr_base64: dados.qr_code_base64 || "",
    expires_at: expira.toISOString() });
});

/* ---------------- travas por coleção (RLS fino) ---------------- */

// conta nova nasce usuário comum, sem premium/comissão forjados no cadastro
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    e.record.set("role", "user");
    e.record.set("premium_until", null);
    e.record.set("broadcast_until", null);
    e.record.set("premium_plan", "");
    e.record.set("can_post_promo", false);
    e.record.set("comissao_pct", 0);
    e.record.set("partner_code", "");
    e.record.set("referred_by", "");
    e.record.set("emailVisibility", false);
  }
  e.next();
}, "users");

// papel/validade/comissão: só o dono muda (e nunca o próprio papel aqui);
// divulgação: dono/moderador; referred_by: a própria conta uma vez só
onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    const orig = e.record.original();
    const souDono = e.auth.get("role") === "owner";
    const souMod = require(`${__hooks}/lib.js`).ehMod(e.auth);
    if (!souDono) {
      for (const campo of ["role", "premium_until", "broadcast_until", "premium_plan",
                           "comissao_pct", "partner_code"]) {
        e.record.set(campo, orig.get(campo));
      }
    }
    if (!souMod) e.record.set("can_post_promo", orig.get("can_post_promo"));
    if (orig.get("referred_by")) e.record.set("referred_by", orig.get("referred_by"));
    if (e.record.id !== e.auth.id && !souMod) {
      throw new ForbiddenError("só a própria conta, moderador ou dono edita este perfil");
    }
    if (e.record.id !== e.auth.id && souMod && !souDono) {
      for (const campo of ["username", "email", "avatar_url", "banner", "title",
                           "main_killer", "main_survivor", "referred_by"]) {
        e.record.set(campo, orig.get(campo));
      }
    }
    // virou parceiro: código de afiliado nasce do nick, se ainda não tem
    if (souDono && e.record.get("role") === "partner") {
      e.record.set("can_post_promo", true);
      if (!e.record.get("partner_code")) {
        e.record.set("partner_code", require(`${__hooks}/lib.js`).slug(e.record.get("username")));
      }
    }
  }
  e.next();
}, "users");

// feed: autor é quem está logado (nunca o que o cliente mandar);
// divulgação: parceiro já é liberado; demais só com liberação ou equipe
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    // dono/moderador concedendo XP/prestígio grava em nome da conta alvo;
    // qualquer outro post continua forçado para quem está logado
    const linkEvento = String(e.record.get("link") || "");
    const concessao = require(`${__hooks}/lib.js`).ehMod(e.auth) &&
      /^sp-social:(prestigio(-set)?:\d+|xp:admin:-?\d+)$/.test(linkEvento) &&
      e.record.get("username");
    // eventos sociais comuns (amizade, curtida e visita de perfil e
    // notificacao lida) qualquer conta logada grava em nome proprio;
    // XP/prestigio continuam exclusivos da moderacao
    const socialComum = /^sp-(feed:)?social:(amigo:[a-z0-9_-]+:(pedido|aceitar|recusar|cancelar|desfazer)|like:[a-z0-9_-]+(:(curtida|descurtida))?|visita:[a-z0-9_-]+|lida:.+)$/.test(linkEvento);
    if (!concessao && !socialComum && /^sp-(feed:)?social:/.test(linkEvento)) {
      throw new ForbiddenError("evento de XP/prestígio só a moderação concede");
    }
    if (linkEvento && !concessao && !socialComum && !/^https:\/\//i.test(linkEvento)) {
      throw new ForbiddenError("link precisa começar com https://");
    }
    if (!concessao) {
      e.record.set("autor", e.auth.id);
      e.record.set("username", e.auth.get("username") || "");
    }
    if (e.record.get("text") && !e.record.get("texto")) e.record.set("texto", e.record.get("text"));
    if (e.record.get("texto") && !e.record.get("text")) e.record.set("text", e.record.get("texto"));
    if (e.record.get("type") === "divulgacao" && e.auth.get("role") !== "partner" && !e.auth.get("can_post_promo") && !require(`${__hooks}/lib.js`).ehMod(e.auth)) {
      throw new ForbiddenError("divulgação no feed precisa de liberação da moderação");
    }
    e.record.set("liberado", true);
  }
  e.next();
}, "feed_posts");
onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth && !require(`${__hooks}/lib.js`).ehMod(e.auth)) {
    const orig = e.record.original();
    if (orig.get("autor") !== e.auth.id) throw new ForbiddenError("só o autor edita esta publicação");
    const linkNovo = String(e.record.get("link") || "");
    if (linkNovo && !/^https:\/\//i.test(linkNovo)) throw new ForbiddenError("link precisa começar com https://");
    e.record.set("autor", orig.get("autor"));
    e.record.set("username", orig.get("username"));
    e.record.set("type", orig.get("type"));
  }
  e.next();
}, "feed_posts");

// feed delete: so o autor ou o dono do site apaga (moderador nao apaga
// post dos outros). Trava no hook alem da deleteRule da colecao
// (autor = @request.auth.id || role = owner), para valer mesmo se a
// regra da colecao derivar numa importacao.
onRecordDeleteRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    const autor = e.record.get("autor");
    if (!e.auth || (e.auth.id !== autor && e.auth.get("role") !== "owner")) {
      throw new ForbiddenError("só o autor da publicação ou o dono do site pode apagar");
    }
  }
  e.next();
}, "feed_posts");

// tickets: autor forçado, nasce aberto
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    // dono/moderador liberando emblema ou confirmando streak grava em nome da conta alvo
    // (inclusive a própria), já aprovado; usuário comum nunca se
    // autoaprova: o ticket dele nasce aberto para a moderação conferir
    const liberacao = require(`${__hooks}/lib.js`).ehMod(e.auth) &&
      (e.record.get("tipo") === "emblema" || e.record.get("tipo") === "ranking") && e.record.get("username");
    if (!liberacao) {
      e.record.set("autor", e.auth.id);
      e.record.set("username", e.auth.get("username") || "");
      e.record.set("status", "aberto");
    } else if (!e.record.get("status")) {
      e.record.set("status", "aberto");
    }
    if (!e.record.get("numero")) {
      e.record.set("numero", "SP-" + Date.now().toString(36).toUpperCase());
    }
    if (e.record.get("assunto") && !e.record.get("titulo")) e.record.set("titulo", e.record.get("assunto"));
    if (e.record.get("mensagem") && !e.record.get("descricao")) e.record.set("descricao", e.record.get("mensagem"));
  }
  e.next();
}, "tickets");

onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth && !require(`${__hooks}/lib.js`).ehMod(e.auth)) {
    const orig = e.record.original();
    if (orig.get("autor") !== e.auth.id) throw new ForbiddenError("só o autor ou a moderação altera este ticket");
    for (const campo of ["autor", "username", "tipo", "status", "resposta", "numero"]) {
      e.record.set(campo, orig.get(campo));
    }
  }
  e.next();
}, "tickets");

// settings: dono tudo; logado só overlay:/ref:/parceiro: do próprio slug
onRecordCreateRequest((e) => { require(`${__hooks}/lib.js`).travaSettings(e); e.next(); }, "site_settings");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib.js`).travaSettings(e); e.next(); }, "site_settings");

// card de parceiro: dono tudo; parceiro só o card dele
onRecordCreateRequest((e) => { require(`${__hooks}/lib.js`).travaCard(e); e.next(); }, "partner_cards");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib.js`).travaCard(e); e.next(); }, "partner_cards");

// overlay: dono e slug forçados pela sessão
onRecordCreateRequest((e) => { require(`${__hooks}/lib.js`).travaOverlay(e); e.next(); }, "overlay_state");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib.js`).travaOverlay(e); e.next(); }, "overlay_state");

// SWF: dono forçado; validação (streak_validada/status aprovado) só mod/dono
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth) {
    e.record.set("dono", e.auth.id);
    e.record.set("owner_username", require(`${__hooks}/lib.js`).slug(e.auth.get("username")));
    if (!require(`${__hooks}/lib.js`).ehMod(e.auth)) {
      e.record.set("streak_validada", 0);
      if (e.record.get("status_validacao") === "aprovado") e.record.set("status_validacao", "aguardando");
    }
  }
  e.next();
}, "swf_teams");
onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.auth && !require(`${__hooks}/lib.js`).ehMod(e.auth)) {
    const orig = e.record.original();
    if (orig.get("dono") !== e.auth.id) throw new ForbiddenError("só o dono do time altera este cadastro");
    e.record.set("dono", orig.get("dono"));
    e.record.set("streak_validada", orig.get("streak_validada"));
    e.record.set("validado_por", orig.get("validado_por"));
    e.record.set("validado_em", orig.get("validado_em"));
    if (e.record.get("status_validacao") === "aprovado" && orig.get("status_validacao") !== "aprovado") {
      e.record.set("status_validacao", "aguardando");
    }
  }
  e.next();
}, "swf_teams");

// pedidos premium: dono só marca comissão paga; o resto é do servidor
onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    const orig = e.record.original();
    for (const campo of ["comprador", "username", "plan", "plano", "amount_cents",
                         "valor_centavos", "partner_slug", "partner_code", "user_id_texto",
                         "ref", "commission_pct", "commission_cents", "comissao_centavos",
                         "premium_until", "paid_at", "status", "produto", "product"]) {
      e.record.set(campo, orig.get(campo));
    }
    if (!e.auth || e.auth.get("role") !== "owner") {
      e.record.set("commission_status", orig.get("commission_status"));
    }
  }
  e.next();
}, "premium_orders");

/* ---------------- privacidade dos campos internos ----------------
   users/partner_cards/site_settings têm leitura pública para perfil,
   vitrine e overlay funcionarem deslogado. Sem isto, a API entregava
   validade Premium, comissão, código duplicado e quem indicou de todo
   mundo. O enrich roda em list/view/create/update/realtime: público só
   recebe premium_ativo (sim/não); detalhe só a própria conta ou o dono.
   O código de afiliado do card (slug/ref) continua público de propósito:
   é o link que o streamer divulga no chat. A lógica mora no lib.js
   porque os handlers rodam isolados. */
onRecordEnrich((e) => { require(`${__hooks}/lib.js`).enrichUsers(e); e.next(); }, "users");
onRecordEnrich((e) => { require(`${__hooks}/lib.js`).enrichPartnerCards(e); e.next(); }, "partner_cards");
onRecordEnrich((e) => { require(`${__hooks}/lib.js`).enrichSiteSettings(e); e.next(); }, "site_settings");
onRecordEnrich((e) => { require(`${__hooks}/lib.js`).enrichPremiumOrders(e); e.next(); }, "premium_orders");

/* Esconder o campo não basta: filtrar por ele revelaria quem indicou
   quem (a lista voltaria só com os indicados). Filtro/ordenação por
   campo interno só para o dono; o site usa as RPCs para o resto. */
onRecordsListRequest((e) => { require(`${__hooks}/lib.js`).guardaFiltroInterno(e, "users"); e.next(); }, "users");
onRecordsListRequest((e) => { require(`${__hooks}/lib.js`).guardaFiltroInterno(e, "partner_cards"); e.next(); }, "partner_cards");
onRecordsListRequest((e) => { require(`${__hooks}/lib.js`).guardaFiltroInterno(e, "site_settings"); e.next(); }, "site_settings");
onRecordsListRequest((e) => { require(`${__hooks}/lib.js`).guardaFiltroInterno(e, "premium_orders"); e.next(); }, "premium_orders");

/* slug do username único: joao.silva, joaosilva e "João Silva" geram o
   mesmo link de overlay/perfil/fila, e nome longo corta em 24 no slug.
   Handler separado, registrado depois das travas de conta acima (que já
   revertem username quando moderador edita outra conta): conta atual
   sem trocar o username não é afetada; username novo/trocado não pode
   colidir com slug de outra conta nem com link antigo gravado. */
onRecordCreateRequest((e) => { require(`${__hooks}/lib.js`).travaUsername(e, true); e.next(); }, "users");
onRecordUpdateRequest((e) => { require(`${__hooks}/lib.js`).travaUsername(e, false); e.next(); }, "users");

/* premium_ativo precisa ser campo de verdade para sobreviver ao
   fields= das listas leves; o enrich recalcula o valor na leitura,
   então validade vencida nunca fica "ativa" por campo velho. */
onBootstrap((e) => { e.next(); require(`${__hooks}/lib.js`).garantirPremiumAtivo(); });
