'use client';
import {useState} from 'react';
import AppIcon from './app-icons';
import {sections, sectionGroups} from './section-directory.mjs';
import {orderedSections} from './section-layout-utils.mjs';
import {canOpenPage} from './access-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {matchesSectionQuery} from './quick-search-utils.mjs';
import {recentSections} from './recent-sections.mjs';

const labels = new Map(sections.flatMap(([, rows]) => rows));
const shortLabels = {sales:'المبيعات', purchases:'المشتريات', inventory:'المخزون', finance:'المالية', reports:'التحصيل والضمان', settings:'الإعدادات'};
const defaultShortcuts = ['sale','system','salesHistory','tahseel','cash','warehouse','installations','warranty'];

export default function GroupedSectionDirectory({profile, order=[], query='', onNavigate}) {
  const [picked, setPicked] = useState(() => {
    try { return sessionStorage.getItem('solar-section-group:' + profile.id) || 'sales'; }
    catch { return 'sales'; }
  });
  const needle = normalizeSearch(query);
  const filtered = sectionGroups.map(group => {
    const available = group.ids.filter(id => canOpenPage(profile, id));
    const matchesGroup = normalizeSearch(group.title).includes(needle);
    const rows = available.filter(id => matchesGroup || matchesSectionQuery(id,labels.get(id),needle)).map(id => [id, labels.get(id)]);
    return {...group, rows:orderedSections(rows, group.fixedOrder ? [] : order)};
  }).filter(group => group.rows.length);
  const active = filtered.find(group => group.id === picked) || filtered[0];
  const shown = needle ? filtered : active ? [active] : [];
  const recent = recentSections(profile);
  const shortcuts = recent.length ? recent : defaultShortcuts.filter(id => canOpenPage(profile, id)).slice(0, 3);

  function go(event, id) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(id);
  }

  function select(id) {
    setPicked(id);
    try { sessionStorage.setItem('solar-section-group:' + profile.id, id); } catch {}
  }

  return <nav className="groupedSectionDirectory workspaceHomeDirectory" aria-label="أقسام البرنامج حسب المجموعات">
    {!needle && <>
      {shortcuts.length > 0 && <div className="dashboardShortcuts">
        <h2 className="workspaceQuickHeading">{recent.length ? 'آخر الأقسام المستخدمة' : 'وصول سريع'}</h2>
        <div className="workspaceHomeQuick">{shortcuts.map(id =>
          <a href={'/?section=' + id} key={id} onClick={event => go(event, id)}>
            <AppIcon name={id} size={19}/><span>{labels.get(id)}</span>
          </a>)}</div>
      </div>}
      <div className="workspaceHomeTabs" aria-label="مجموعات أقسام البرنامج">
        {filtered.map(group => <button type="button" key={group.id} className={group.color} aria-pressed={active?.id === group.id} onClick={() => select(group.id)}>
          <AppIcon name={group.icon} size={19}/><span>{shortLabels[group.id]}</span>
        </button>)}
      </div>
    </>}
    {shown.map(group => <section className={'workspaceHomeGroup ' + group.color} key={group.id}>
      <header><div><h2>{group.title}</h2><p>{group.description}</p></div><small>{group.rows.length} قسم</small></header>
      <div className="workspaceHomeLinks">{group.rows.map(([id, label]) =>
        <a key={id} href={'/?section=' + id} onClick={event => go(event, id)}>
          <span className="workspaceHomeIcon"><AppIcon name={id} size={22}/></span><b>{label}</b><AppIcon name="arrow" size={16}/>
        </a>)}</div>
    </section>)}
    {!filtered.length && <p className="uiEmpty" role="status">لا يوجد قسم بهذا الاسم.</p>}
  </nav>;
}
