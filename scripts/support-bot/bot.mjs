// Commands do not award entitlements. Only settlement records read from Telegram
// by this server may reach the service-role settlement RPCs.
export const intAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const userId = n => Number.isSafeInteger(n) && n > 0;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const invoiceId = payload => typeof payload === 'string' && payload.startsWith('mw:') &&
  UUID.test(payload.slice(3)) ? payload.slice(3) : null;
const chargeId = s => typeof s === 'string' && s.length > 0 && s.length <= 2048;
const forward = m => !!(m?.forward_origin || m?.forward_date || m?.forward_from || m?.via_bot);
const isPrivateOrigin = m => m?.chat?.type === 'private' && userId(m.from?.id) &&
  m.chat.id === m.from.id && m.from.is_bot !== true && !forward(m);

export const help = 'Поддержка Meowave добровольная. Базовый плеер бесплатный. В Meowave войди в профиль и нажми кнопку поддержки, чтобы связать аккаунты.\n\nЗатем отправь /donate 50 (или свою сумму от 1 ⭐). Уровни накопительные: 100 ⭐ — Supporter, 250 — Verified Supporter, 500 — Supporter Plus, 1000 — Patron и закрытая бета.\n/terms — условия, /paysupport — помощь с оплатой.';

// Changing the checkout terms invalidates old confirmation buttons.
const termsVersion = 'v1';
const terms = 'Разовый платёж в целых Telegram Stars, не подписка. Суммы складываются для связанного профиля: 100 ⭐ — Supporter, 250 — Verified Supporter, 500 — Supporter Plus, 1000 — Patron и доступ к опубликованным закрытым бета-сборкам. Галочка отмечает поддержку, не личность. Новых сборок прямо сейчас может не быть. Базовые функции и стабильные релизы бесплатны. Возврат уменьшает сумму и соответствующие бонусы. Telegram не решает споры по этой покупке: помощь и возвраты — /paysupport.';

export function makeHandler({ api, rpc, enqueue, supportContact, username, warn = () => {} }) {
  // A reply is never proof of payment. Don't repeat a committed transaction
  // (or block the update stream) because a user blocked the bot after paying.
  const say = async (chat_id, text) => {
    try { await api('sendMessage', {chat_id, text}, 4500); }
    catch (e) { warn('reply not delivered', e); }
  };
  const sendInvoice = async (tg, amount) => {
    let invoice;
    try { invoice = await rpc('support_open_invoice', {tg, amount}); }
    catch (e) { warn('invoice unavailable', e); return say(tg,e.code==='MW004'?'Слишком много новых счетов. Попробуй через минуту.':'Счёт сейчас недоступен. Попробуй позже.'); }
    if (!invoice) return say(tg,'Сначала привяжи Telegram из своего профиля Meowave.');
    if (typeof invoice !== 'string' || !UUID.test(invoice)) throw new Error('Unexpected invoice ID');
    // Single-chat private invoice. A forwarded copy does not have a pay button.
    try {
      await api('sendInvoice', {chat_id:tg, title:'Поддержать Meowave', currency:'XTR',
        description:'Разовая поддержка проекта. Звёзды суммируются для привязанного профиля; базовый плеер бесплатный. Условия: /terms, помощь: /paysupport.',
        payload:'mw:'+invoice, provider_token:'', start_parameter:'support',
        prices:[{label:'Поддержка проекта', amount}]});
    } catch (e) {
      warn('invoice delivery uncertain', e);
      return say(tg,'Не удалось подтвердить отправку счёта. Если он не появился, попробуй /donate с другой суммой или позже.');
    }
  };
  return async function handle(u) {
    if (!u || !Number.isSafeInteger(u.update_id) || u.update_id < 0) return;
    if (u.pre_checkout_query) {
      const q = u.pre_checkout_query;
      if (!q.id) return;
      const invoice = invoiceId(q.invoice_payload);
      let ok = false;
      if (q.currency === 'XTR' && invoice && userId(q.from?.id) && intAmount(q.total_amount)) {
        // Fail closed within Telegram's 10-second pre-checkout deadline.
        try { ok = (await rpc('support_check_invoice', {
          invoice, tg:q.from.id, amount:q.total_amount, checkout:q.id,
        }, 2800)) === true; } catch (e) { warn('checkout unavailable', e); }
      }
      try {
        await api('answerPreCheckoutQuery', {pre_checkout_query_id:q.id, ok,
          ...(!ok ? {error_message:'Счёт устарел или временно недоступен. Создай новый через /donate.'} : {})}, 4000);
      } catch (e) { warn('checkout answer not delivered', e); }
      return;
    }
    if (u.callback_query) {
      const q = u.callback_query, tg=q.from?.id;
      // The buyer, the private chat, the displayed amount and terms version
      // must agree. User-supplied data never grants a purchase or a reward.
      const fields=typeof q.data==='string' ? q.data.split(':') : [];
      const amount=Number(fields[3]);
      const valid = q.message?.chat?.type==='private' && userId(tg) && q.message.chat.id===tg &&
        q.from.is_bot!==true && !forward(q.message) && fields.length===4 &&
        fields[0]==='accept' && fields[1]===termsVersion && fields[2]===String(tg) &&
        /^\d{1,10}$/.test(fields[3]) && intAmount(amount);
      try { await api('answerCallbackQuery',{callback_query_id:q.id,...(!valid ?
        {text:'Запроси новые условия через /donate.', show_alert:true} : {})},3000); }
      catch(e) { warn('callback answer unavailable',e); }
      if(valid) await sendInvoice(tg,amount);
      return;
    }
    const m = u.message;
    if (!m || m.chat?.type !== 'private' || forward(m)) return;
    const paid = m.successful_payment, refund = m.refunded_payment;
    if (paid || refund) {
      // Ignore other currencies/products. This should be a dedicated bot, not
      // an existing multipurpose merchant bot. A refund may have no from field.
      const p = paid || refund, invoice = invoiceId(p.invoice_payload);
      if (p.currency !== 'XTR' || typeof p.invoice_payload !== 'string' || !p.invoice_payload.startsWith('mw:')) return;
      if (!invoice || !chargeId(p.telegram_payment_charge_id) || (paid && (!isPrivateOrigin(m) || !intAmount(p.total_amount)))) {
        // An unexpected provider receipt must neither silently disappear nor
        // block every subsequent user. Keep only the minimal reconciliation
        // clues, not the full update or arbitrary body.
        await enqueue({kind:'review',id:u.update_id,reason:'invalid '+(paid?'payment':'refund')+' fields',
          tg:userId(m.from?.id)?m.from.id:null,amount:Number.isSafeInteger(p.total_amount)?p.total_amount:null,
          invoice:invoice||null,charge:typeof p.telegram_payment_charge_id==='string'?p.telegram_payment_charge_id.slice(0,2048):null});
        return;
      }
      const record = {kind: paid ? 'payment' : 'refund', id:u.update_id, charge:p.telegram_payment_charge_id};
      if (paid) Object.assign(record, {invoice, tg:m.from.id, amount:p.total_amount});
      // Failure must abort the poll batch BEFORE Telegram receives its offset.
      await enqueue(record);
      return;
    }
    if (!isPrivateOrigin(m) || typeof m.text !== 'string') return;
    const cmd = /^\/(start|donate|terms|paysupport|help|support)(?:@(\w+))?(?:\s+(.*?))?\s*$/i.exec(m.text.trim());
    if (!cmd || (cmd[2] && cmd[2].toLowerCase() !== username.toLowerCase())) return;
    const action = cmd[1].toLowerCase(), arg = (cmd[3] || '').trim(), tg = m.from.id;
    if (action === 'paysupport' || action === 'support') {
      return say(tg, 'С вопросом об оплате или возврате напиши оператору: '+supportContact+
        '. Укажи номер операции из квитанции Telegram. Не отправляй пароли, коды входа или ссылку привязки.');
    }
    if (action === 'terms') return say(tg, terms+' Контакт: '+supportContact+'.');
    if (action === 'help' || (action === 'start' && (!arg || arg === 'donate' || arg === 'support'))) return say(tg, help);
    if (action === 'start') {
      if (!/^[a-f0-9]{48}$/.test(arg)) return say(tg,'Нужна новая ссылка из профиля Meowave.');
      let linked;
      try { linked = await rpc('support_link_telegram', {token:arg, tg}); }
      catch (e) { warn('link unavailable', e); return say(tg,'Сервис привязки недоступен. Попробуй позже с новой ссылкой из профиля.'); }
      return say(tg, linked === true ? 'Профиль Meowave привязан. Теперь можно поддержать проект: /donate 25 или своя сумма. Условия: /terms.' :
        'Не получилось привязать профиль. Запроси новую ссылку в Meowave; если аккаунт уже связан с другим Telegram, напиши в /paysupport.');
    }
    if (!/^\d{1,10}$/.test(arg) || !intAmount(Number(arg))) return say(tg, 'Введи сумму в целых звёздах, например /donate 7. Можно от 1 ⭐.');
    const amount = Number(arg);
    try {
      await api('sendMessage',{chat_id:tg,text:terms+'\n\nСумма: '+amount+' ⭐. Получить счёт на этих условиях?',
        reply_markup:{inline_keyboard:[[{text:'Согласен, получить счёт на '+amount+' ⭐',
          callback_data:'accept:'+termsVersion+':'+tg+':'+amount}]]}});
    } catch(e) { warn('checkout terms not delivered',e); }
  };
}

export async function settle(record, rpc) {
  if (record.kind === 'refund') return rpc('support_record_refund', {charge:record.charge});
  if (record.kind !== 'payment') throw new Error('Unknown settlement type');
  return rpc('support_record_payment', {invoice:record.invoice, tg:record.tg,
    amount:record.amount, charge:record.charge});
}
