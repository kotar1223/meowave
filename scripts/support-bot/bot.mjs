// Commands do not award entitlements. Only settlement records read from Telegram
// by this server may reach the service-role settlement RPCs.
export const intAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
// Russian keyboard/numeric formatting frequently includes non-breaking spaces.
// Accept only unambiguous groups of three digits, not decimals, signs, or
// mixed separators. Always display the normalized exact integer before billing.
export function parseAmount(text){
  if(typeof text!=='string')return null;
  let digits=text;
  if(/^[1-9]\d{0,2}([ \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(text))digits=text.replace(/[ \u00a0\u202f]/g,'');
  if(!/^\d{1,10}$/.test(digits))return null;
  const n=Number(digits);
  return intAmount(n)?n:null;
}
const userId = n => Number.isSafeInteger(n) && n > 0;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const invoiceId = payload => typeof payload === 'string' && payload.startsWith('mw:') &&
  UUID.test(payload.slice(3)) ? payload.slice(3) : null;
const chargeId = s => typeof s === 'string' && s.length > 0 && s.length <= 2048;
const forward = m => !!(m?.forward_origin || m?.forward_date || m?.forward_from || m?.via_bot);
const isPrivateOrigin = m => m?.chat?.type === 'private' && userId(m.from?.id) &&
  m.chat.id === m.from.id && m.from.is_bot !== true && !forward(m);

const levels = [[100,'Supporter'],[250,'Verified Supporter'],[500,'Supporter Plus'],[1000,'Patron и закрытая бета']];
const levelLine = levels.map(([n,name]) => n+' ⭐ — '+name).join(', ')+'.';
export const help = 'Поддержка Meowave добровольная. Базовый плеер бесплатный. В Meowave открой «Профиль → Поддержать Meowave», чтобы привязать Telegram.\n\n/donate — выбрать сумму или /donate 50 (любая целая сумма от 1 ⭐).\n/status — твоя накопительная поддержка.\n/terms — условия, /paysupport — помощь с оплатой.\n\n'+levelLine;
const unlinkedHelp = '\n\n/anon — разовая поддержка без привязки профиля, без значков или беты. Такой платёж нельзя зачесть профилю позже.';
const termsVersion = 'v2';
const linkedTerms = 'Разовый платёж в целых Telegram Stars, не подписка. Суммы складываются для связанного профиля: '+levelLine+' Галочка отмечает поддержку, не личность. Новых бета-сборок прямо сейчас может не быть. Базовые функции и стабильные релизы бесплатны. Возврат уменьшает сумму и соответствующие бонусы. Telegram не решает споры по этой покупке: помощь и возвраты — /paysupport.';
const unlinkedTerms = 'Разовая добровольная поддержка проекта в целых Telegram Stars без привязки профиля. Платёж не даёт значков, накопительного статуса или доступа к бете и не переносится в профиль после привязки. Telegram и оператор сохраняют сведения о плательщике и операции для оплаты и возврата; это не скрытие личности от платёжной системы. Базовый плеер бесплатный, подписки нет. Telegram не решает споры по этой покупке: помощь и возвраты — /paysupport.';
const validTotal = n => (typeof n==='number' && Number.isSafeInteger(n) && n>=0) ||
  (typeof n==='string' && /^\d{1,19}$/.test(n));
function statusText(status,enableUnlinked){
  if (!status || typeof status.linked!=='boolean'||!validTotal(status.stars)||(!status.linked&&BigInt(status.stars)!==0n))
    return 'Не удалось получить статус. Попробуй позже или открой профиль Meowave.';
  if (!status.linked) return 'Telegram пока не связан с профилем. Открой «Профиль → Поддержать Meowave» и перейди по новой ссылке.'+(enableUnlinked?' Платежи без привязки (/anon) не переносятся в профиль.':'');
  const stars=BigInt(status.stars), next=levels.find(([n])=>BigInt(n)>stars);
  const current=levels.filter(([n])=>BigInt(n)<=stars).at(-1)?.[1];
  return 'Накопительная поддержка: '+stars+' ⭐ (после возвратов).\n'+
    (current?'Твой уровень: '+current+'.\n':'Пока нет значка поддержки.\n')+
    (next?'До «'+next[1]+'» осталось '+(BigInt(next[0])-stars)+' ⭐.':'Все уровни поддержки открыты. Бета доступна, когда в Meowave опубликована сборка.')+
    '\n/donate — добровольно поддержать ещё, /paysupport — помощь с оплатой.';
}

export function makeHandler({ api, rpc, enqueue, supportContact, username, enableUnlinked=false, warn = () => {} }) {
  // A reply is never proof of payment. Don't repeat a committed transaction
  // (or block the update stream) because a user blocked the bot after paying.
  const say = async (chat_id, text, reply_markup) => {
    try { await api('sendMessage', {chat_id, text,...(reply_markup?{reply_markup}:{})}, 4500); }
    catch (e) { warn('reply not delivered', e); }
  };
  const enabled = mode => mode==='linked'||(mode==='unlinked'&&enableUnlinked===true);
  const choice = (step,mode,tg,amount) => [step,termsVersion,mode,tg,amount].join(':');
  function chooseAmount(tg,mode){
    if (!enabled(mode)) return say(tg,'Поддержка без привязки пока недоступна.');
    const quick=[25,100,250,500,1000].map(amount=>({text:amount+' ⭐',callback_data:choice('choose',mode,tg,amount)}));
    return say(tg,(mode==='unlinked'?'Поддержка без профиля и без бонусов.':'Накопительная поддержка связанного профиля.')+
      '\nВыбери сумму или введи любую целую от 1 ⭐: '+(mode==='unlinked'?'/anon':'/donate')+' 50.',
      {inline_keyboard:[quick.slice(0,2),quick.slice(2,4),quick.slice(4)]});
  }
  function showTerms(tg,mode,amount){
    if(!enabled(mode))return say(tg,'Поддержка без привязки пока недоступна.');
    return say(tg,(mode==='unlinked'?unlinkedTerms:linkedTerms)+'\n\nСумма: '+amount+' ⭐. Получить счёт на этих условиях?',
      {inline_keyboard:[[{text:'Согласен, получить счёт на '+amount+' ⭐',callback_data:choice('accept',mode,tg,amount)}]]});
  }
  const sendInvoice = async (tg, amount, mode) => {
    if(!enabled(mode))return say(tg,'Поддержка без привязки пока недоступна.');
    const unlinked=mode==='unlinked';
    let invoice;
    try { invoice = await rpc(unlinked?'support_open_anonymous_invoice':'support_open_invoice', {tg, amount}); }
    catch (e) { warn('invoice unavailable', e); return say(tg,e.code==='MW004'?'Слишком много новых счетов. Попробуй через минуту.':e.code==='MW006'?'Поддержка без привязки пока недоступна.':'Счёт сейчас недоступен. Попробуй позже.'); }
    if (!invoice) return say(tg,unlinked?'Счёт сейчас недоступен. Попробуй позже.':'Сначала привяжи Telegram из своего профиля Meowave.'+(enableUnlinked?' Если не хочешь привязывать профиль, выбери /anon (без бонусов).':''));
    if (typeof invoice !== 'string' || !UUID.test(invoice)) throw new Error('Unexpected invoice ID');
    // Single-chat private invoice. A forwarded copy does not have a pay button.
    try {
      await api('sendInvoice', {chat_id:tg, title:unlinked?'Поддержать Meowave без профиля':'Поддержать Meowave', currency:'XTR',
        description:unlinked?'Разовая поддержка без привязки и без бонусов. Не переносится в профиль. Помощь с оплатой и возвратом: /paysupport.':
          'Разовая поддержка проекта. Звёзды суммируются для привязанного профиля; базовый плеер бесплатный. Условия: /terms, помощь: /paysupport.',
        payload:'mw:'+invoice, provider_token:'', start_parameter:'support',
        prices:[{label:'Поддержка проекта', amount}]});
    } catch (e) {
      warn('invoice delivery uncertain', e);
      return say(tg,'Не удалось подтвердить отправку счёта. Если он не появился, попробуй '+(unlinked?'/anon':'/donate')+' позже.');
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
      const [step,version,mode,buyer,rawAmount]=fields, amount=Number(rawAmount);
      const valid = q.message?.chat?.type==='private' && userId(tg) && q.message.chat.id===tg &&
        q.from.is_bot!==true && !forward(q.message) && fields.length===5&&
        (step==='accept'||step==='choose')&&version===termsVersion&&enabled(mode)&&buyer===String(tg)&&
        /^\d{1,10}$/.test(rawAmount)&&intAmount(amount);
      try { await api('answerCallbackQuery',{callback_query_id:q.id,...(!valid ?
        {text:'Запроси новые условия через /donate.', show_alert:true} : {})},3000); }
      catch(e) { warn('callback answer unavailable',e); }
      if(valid) {
        if(step==='choose') await showTerms(tg,mode,amount);
        else await sendInvoice(tg,amount,mode);
      }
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
    const cmd = /^\/(start|donate|terms|paysupport|help|support|status|anon)(?:@(\w+))?(?:\s+(.*?))?\s*$/i.exec(m.text.trim());
    if (!cmd || (cmd[2] && cmd[2].toLowerCase() !== username.toLowerCase())) return;
    const action = cmd[1].toLowerCase(), arg = (cmd[3] || '').trim(), tg = m.from.id;
    if (action === 'paysupport' || action === 'support') {
      return say(tg, 'С вопросом об оплате или возврате напиши оператору: '+supportContact+
        '. Укажи номер операции из квитанции Telegram. Не отправляй пароли, коды входа или ссылку привязки.');
    }
    if (action === 'terms') return say(tg, linkedTerms+(enableUnlinked?'\n\n'+unlinkedTerms:'')+' Контакт: '+supportContact+'.');
    if (action === 'status') {
      let status;
      try{status=await rpc('support_bot_status',{tg});}catch(e){warn('status unavailable',e);}
      return say(tg,statusText(status,enableUnlinked));
    }
    if (action === 'help' || (action === 'start' && !arg)) return say(tg,help+(enableUnlinked?unlinkedHelp:''));
    if (action === 'start' && (arg==='donate'||arg==='support')) return chooseAmount(tg,'linked');
    if (action === 'start' && arg==='anon') return chooseAmount(tg,'unlinked');
    if (action === 'start') {
      if (!/^[a-f0-9]{48}$/.test(arg)) return say(tg,'Нужна новая ссылка из профиля Meowave.');
      let linked;
      try { linked = await rpc('support_link_telegram', {token:arg, tg}); }
      catch (e) { warn('link unavailable', e); return say(tg,'Сервис привязки недоступен. Попробуй позже с новой ссылкой из профиля.'); }
      return say(tg, linked === true ? 'Профиль Meowave привязан. Теперь можно поддержать проект: /donate 25 или своя сумма. Условия: /terms.' :
        'Не получилось привязать профиль. Запроси новую ссылку в Meowave; если аккаунт уже связан с другим Telegram, напиши в /paysupport.');
    }
    const mode=action==='anon'?'unlinked':'linked';
    if (!enabled(mode)) return say(tg,'Поддержка без привязки пока недоступна.');
    if (!arg) return chooseAmount(tg,mode);
    const amount=parseAmount(arg);
    if (amount===null) return say(tg, 'Введи целое число звёзд без дробей, например '+(mode==='unlinked'?'/anon':'/donate')+' 7. Можно от 1 ⭐.');
    return showTerms(tg,mode,amount);

  };
}

export async function settle(record, rpc) {
  let total;
  if (record.kind === 'refund') total=await rpc('support_record_refund', {charge:record.charge});
  else if (record.kind === 'payment') total=await rpc('support_record_payment', {invoice:record.invoice, tg:record.tg,
    amount:record.amount, charge:record.charge});
  else throw new Error('Unknown settlement type');
  if (total!==null&&!validTotal(total)) throw new Error('Unconfirmed settlement');
  return total;
}
