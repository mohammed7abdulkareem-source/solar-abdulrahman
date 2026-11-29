'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {canEditExchangeRate,exchangeRateError} from './currency-utils.mjs';
import {loadExchangeRate,saveExchangeRate,setExchangeRateAutomation} from './currency-store.mjs';
import {moneyInput,money} from './supplier-utils.mjs';
import './exchange-rate.css';

const cities = {baghdad:'بغداد', kirkuk:'كركوك', erbil:'أربيل', basra:'البصرة'};
const timestamp = new Intl.DateTimeFormat('ar-IQ', {
  timeZone:'Asia/Baghdad', year:'numeric', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'
});
function timeLabel(value) {
  const time = value && new Date(value);
  return time && Number.isFinite(time.getTime()) ? timestamp.format(time) : '';
}

export default function ExchangeRate({profile}) {
  return <ExchangeRateSettings key={profile?.id} permitted={canEditExchangeRate(profile)}/>;
}

function ExchangeRateSettings({permitted}) {
  const [current,setCurrent] = useState(null);
  const [draft,setDraft] = useState(null);
  const [cityDraft,setCityDraft] = useState(null);
  const [refreshing,setRefreshing] = useState(false);
  const [saving,setSaving] = useState('');
  const [readError,setReadError] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const request = useRef(0), reading = useRef(false), writing = useRef(false);
  const auto = current?.autoEnabled === true;
  const ready = current?.sourceReady === true && current.autoRevision != null;
  const savedCity = current?.sourceCity ?? 'baghdad';
  const city = cityDraft?.value ?? savedCity;
  const cityChanged = city !== savedCity;
  const cityConflict = cityChanged && String(cityDraft?.revision) !== String(current?.autoRevision);
  const rate = draft?.value ?? (current?.rate == null ? '' : String(current.rate));
  const staleDraft = draft && String(current?.revision) !== String(draft.revision);

  const refresh = useCallback(async () => {
    if (reading.current || writing.current || document.hidden) return;
    reading.current = true;
    const ticket = ++request.current;
    setRefreshing(true);
    try {
      const data = await loadExchangeRate();
      if (ticket === request.current) { setCurrent(data); setReadError(''); }
    } catch {
      if (ticket === request.current) setReadError('تعذّر جلب آخر إعدادات الصرف. أعد المحاولة من زر التحديث.');
    } finally {
      if (ticket === request.current) { reading.current = false; setRefreshing(false); }
    }
  }, []);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return () => {
      request.current++;
      reading.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  }, [refresh]);

  async function update(kind, enabled) {
    if (!permitted || !current || writing.current) return;
    if (kind === 'manual') {
      if (auto || staleDraft || current.revision == null) return;
      const validation = exchangeRateError('USD',rate);
      if (validation) { setError(validation); return; }
    } else {
      if (current.autoRevision == null || (enabled && !ready)) return;
      if ((enabled || kind === 'city') && cityConflict) return;
      if (kind === 'city' && (!cityChanged || !Object.hasOwn(cities,city))) return;
    }

    const targetCity = kind === 'city' || enabled ? city : savedCity;
    const ticket = ++request.current;
    writing.current = true;
    reading.current = false;
    setRefreshing(false); setSaving(kind); setError(''); setNotice('');
    let reconcile = false;
    try {
      const settings = kind === 'manual'
        ? await saveExchangeRate(rate, draft?.revision ?? current.revision)
        : await setExchangeRateAutomation(enabled,current.autoRevision,targetCity);
      if (ticket !== request.current) return;
      // Older manual-save responses contain only rate fields.
      setCurrent(previous => ({...previous, ...settings}));
      setReadError('');
      if (kind === 'manual') {
        setDraft(null);
        setNotice('تم اعتماد السعر للعمليات الجديدة.');
      } else if (kind === 'city' && settings?.sourceCity === city && settings.autoEnabled === enabled) {
        setCityDraft(null);
        setNotice('تم اعتماد تسعيرة ' + cities[city] + ' كمصدر للصرف.');
      } else if (kind === 'auto' && settings?.autoEnabled === enabled && settings.sourceCity === targetCity) {
        if (enabled) setCityDraft(null);
        else if (cityDraft && !cityConflict) setCityDraft({...cityDraft,revision:settings.autoRevision});
        setNotice(enabled ? 'تم تشغيل سعر الصرف الآلي.' : 'تم إيقاف سعر الصرف الآلي.');
      } else {
        setError('تعذّر تأكيد تغيير طريقة تحديث السعر.');
        reconcile = true;
      }
    } catch (cause) {
      if (ticket !== request.current) return;
      const conflict = ['40001','PT409'].includes(cause?.code);
      setError(conflict ? 'تغيّرت الإعدادات أثناء التعديل. راجع آخر تحديث قبل المحاولة مجدداً.'
        : /[\u0600-\u06ff]/.test(cause?.message || '') ? cause.message : 'تعذّر تأكيد الحفظ. راجع الإعدادات المحدّثة قبل إعادة المحاولة.');
      reconcile = true;
    } finally {
      writing.current = false;
      if (ticket === request.current) {
        setSaving('');
        if (reconcile) refresh();
      }
    }
  }

  const hasRate = current?.rate != null;
  const updated = timeLabel(current?.updatedAt), quoted = timeLabel(current?.sourceQuotedAt);
  const lastChecked = timeLabel(current?.lastCheckedAt), lastSuccess = timeLabel(current?.lastSuccessAt);
  const syncError = current?.syncStatus === 'error';
  const sourceStatus = !current?.sourceReady ? 'مصدر الأسعار غير مربوط بعد'
    : auto ? syncError ? 'تعذّر تحديث السعر من المصدر' : current.syncStatus === 'ok' ? 'آخر تحقق ناجح' : 'بانتظار التحديث من المصدر'
    : 'التحديث الآلي متوقف';

  return <section className="exchangeRatePage fxRateSettings" aria-labelledby="fx-rate-title">
    <header className="fxRateHeading">
      <div><h2 id="fx-rate-title">سعر صرف الدولار</h2><p>السعر المعتمد للعمليات الجديدة بالدينار العراقي</p></div>
      <button type="button" className="fxRateRefresh" onClick={refresh} disabled={refreshing || !!saving} aria-label="تحديث إعدادات سعر الصرف" aria-busy={refreshing}>
        <AppIcon name="refresh" size={19}/><span>تحديث</span>
      </button>
    </header>
    {readError && <p className="workflowError" role="alert">{readError}</p>}
    {!current && !readError && <p role="status">جاري تحميل سعر الصرف…</p>}
    {current && <>
      <div className="fxRateQuote">
        <div><span>السعر المعتمد لدولار واحد</span><strong>{hasRate ? <><bdi>{money(current.rate)}</bdi><small>د.ع</small></> : 'غير محدد'}</strong></div>
        <div><span>ما يعادل 100 دولار</span><strong>{hasRate ? <><bdi>{money(Number(current.rate)*100)}</bdi><small>د.ع</small></> : 'غير محدد'}</strong></div>
      </div>
      {updated && <p className="fxRateTime">آخر تغيير للسعر <time dateTime={current.updatedAt}>{updated}</time></p>}
      <section className="fxRatePanel">
        <div className="fxRateSource"><span className="fxRateSourceIcon"><AppIcon name="exchangeRate" size={22}/></span>
          <div><h3>عزم الشرق البورصة</h3><p>سعر البورصة المعروض · دينار لكل دولار</p></div>
        </div>
        {permitted && current.autoRevision != null ? <div className="fxRateCity">
          <label htmlFor="fx-source-city">مدينة البورصة</label>
          <div><select id="fx-source-city" value={city} disabled={!!saving} onChange={event=>{
            const selected = event.target.value;
            setCityDraft(selected === savedCity ? null : {value:selected,revision:cityDraft?.revision ?? current.autoRevision});
            setNotice('');setError('');
          }}>{Object.entries(cities).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
          {cityChanged && <button type="button" disabled={!!saving || cityConflict} onClick={()=>update('city',auto)}>{saving === 'city' ? 'جاري الحفظ…' : 'حفظ اختيار المدينة'}</button>}</div>
          {cityChanged && <small>المدينة المعتمدة حالياً {cities[savedCity]}.{!auto && <> يُعتمد اختيار {cities[city]} عند تشغيل السعر الآلي.</>}</small>}
          {cityConflict && <div className="fxRateReview" role="status"><p>تغيّرت إعدادات المصدر أثناء اختيار المدينة.</p><button type="button" onClick={()=>{setCityDraft({...cityDraft,revision:current.autoRevision});setError('');}}>راجعت الإعدادات الحالية</button></div>}
        </div> : <p className="fxRateTime">مدينة البورصة · {cities[savedCity]}</p>}
        {permitted && <label className="fxRateToggle">
          <input type="checkbox" checked={auto} disabled={!!saving || current.autoRevision == null || (!auto && (!ready || cityConflict))}
            onChange={event=>update('auto',event.target.checked)} aria-describedby="fx-source-status" aria-busy={saving === 'auto'}/>
          <span>تشغيل سعر الصرف الآلي</span>
        </label>}
        <div className="fxRateSync" id="fx-source-status">
          {saving === 'auto' && <p role="status">جاري حفظ طريقة تحديث السعر…</p>}
          <p data-status={syncError && auto ? 'error' : current.sourceReady && auto && current.syncStatus==='ok' ? 'ok' : 'waiting'}>{sourceStatus}</p>
          {!current.sourceReady && <small>يتاح التشغيل بعد ربط مصدر أسعار موثوق من عزم الشرق.</small>}
          {auto && syncError && <small>يبقى آخر سعر معتمد سارياً إلى أن ينجح التحديث.</small>}
          <dl>
            <div><dt>آخر سعر منشور في {cities[savedCity]}</dt><dd>{current.sourceRate == null ? 'لم تصل تسعيرة بعد' : <><bdi>{money(current.sourceRate)}</bdi> د.ع لكل دولار</>}</dd></div>
            {quoted && <div><dt>وقت نشر سعر البورصة</dt><dd><time dateTime={current.sourceQuotedAt}>{quoted}</time></dd></div>}
            {lastChecked && <div><dt>آخر تحقق من المصدر</dt><dd><time dateTime={current.lastCheckedAt}>{lastChecked}</time></dd></div>}
            {lastSuccess && <div><dt>آخر مزامنة ناجحة</dt><dd><time dateTime={current.lastSuccessAt}>{lastSuccess}</time></dd></div>}
          </dl>
        </div>
      </section>
      {permitted && !auto && <form className="fxRatePanel fxRateManual" onSubmit={event=>{event.preventDefault();update('manual');}}>
        <h3>تحديد السعر يدوياً</h3>
        <label htmlFor="fx-manual-rate">عدد الدنانير مقابل دولار واحد</label>
        <input id="fx-manual-rate" aria-label="سعر الصرف" inputMode="decimal" dir="ltr" value={rate} disabled={!!saving}
          onChange={event=>{setDraft({value:moneyInput(event.target.value),revision:draft?.revision ?? current.revision});setError('');setNotice('');}} required/>
        {Number(rate)>0 && <small>يعادل <bdi>{money(Number(rate)*100)}</bdi> د.ع لكل 100 دولار</small>}
        {staleDraft && <div className="fxRateReview" role="status"><p>تغيّر السعر المعتمد أثناء التعديل. راجع السعر أعلاه قبل حفظ القيمة المدخلة.</p>
          <button type="button" onClick={()=>{setDraft({...draft,revision:current.revision});setError('');}}>راجعت السعر الحالي</button></div>}
        <button type="submit" className="fxRateSave" disabled={!!saving || !!staleDraft || current.revision == null}>{saving === 'manual' ? 'جاري الحفظ…' : 'حفظ سعر الصرف'}</button>
      </form>}
      <p className="fxRateTime">يُحفظ سعر الصرف مع كل شراء وتسديد. تُحسب كلفة مواد الدولار للبيوع الجديدة بالسعر المعتمد.</p>
    </>}
    {error && <p className="workflowError" role="alert">{error}</p>}
    {notice && <p className="workflowSuccess" role="status">{notice}</p>}
  </section>;
}
