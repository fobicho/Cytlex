import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Building2, ExternalLink, Loader2, UserRound, Users, X } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { kanpaiSession } from '../lib/kanpaiSession.js';
import { useI18n } from '../lib/i18n.js';
import { useScale, fontPx } from '../lib/useScale.js';
import { attachHorizontalScrollFade, revealHorizontalScrollItem } from '../lib/horizontalScrollFade.js';

const relationsById = new Map();

function loadRelations(id) {
  const key = String(id);
  if (!relationsById.has(key)) {
    const request = kanpaiSession.request(`/media/${encodeURIComponent(key)}`, {
      params: { include: 'characters,staff,studios' }
    }).then((response) => response.data || {}).catch((error) => {
      relationsById.delete(key);
      throw error;
    });
    relationsById.set(key, request);
  }
  return relationsById.get(key);
}

function relationName(item, language) {
  const name = item?.name;
  if (typeof name === 'string') return name;
  return name?.full || name?.[language] || name?.english || name?.romaji || name?.native || '';
}

function roleName(role) {
  const value = String(role || '').replaceAll('_', ' ').trim().toLocaleLowerCase();
  return value ? value[0].toLocaleUpperCase() + value.slice(1) : '';
}

function relationRows(media, language, t) {
  const characters = (media?.characters || []).map((credit) => ({
    id: credit.character?.id,
    name: relationName(credit.character, language),
    image: credit.character?.image?.medium,
    url: credit.character?.url,
    detail: [roleName(credit.role), credit.voice_actor?.name?.full ? t('Voz de {name}', { name: credit.voice_actor.name.full }) : ''].filter(Boolean).join(' · ')
  })).filter((item) => item.name);

  const peopleCredits = [
    ...(media?.staff || []).map((credit) => ({ person: credit.person, roles: credit.roles || [] })),
    ...(media?.characters || []).filter((credit) => credit.voice_actor).map((credit) => ({
      person: credit.voice_actor,
      roles: [t('Voz de {name}', { name: relationName(credit.character, language) })]
    }))
  ];
  const peopleById = new Map();
  for (const credit of peopleCredits) {
    const person = credit.person;
    const name = relationName(person, language);
    if (!person || !name) continue;
    const key = String(person.id || name);
    const existing = peopleById.get(key);
    const roles = (credit.roles || []).map(roleName).filter(Boolean);
    if (existing) existing.detail = [...new Set([...existing.detail.split(' · ').filter(Boolean), ...roles])].join(' · ');
    else peopleById.set(key, {
      id: person.id,
      name,
      image: person.image?.medium,
      url: person.url,
      detail: [...new Set(roles)].join(' · ')
    });
  }

  const companies = (media?.studios || []).map((company) => ({
    id: company.id,
    name: relationName(company, language),
    image: company.image?.medium,
    url: company.url,
    detail: roleName(company.type)
  })).filter((item) => item.name);

  return { characters, people: [...peopleById.values()], companies };
}

const sections = [
  { id: 'characters', label: 'Personajes', icon: UserRound },
  { id: 'people', label: 'Personas', icon: Users },
  { id: 'companies', label: 'Compañías', icon: Building2 }
];

export default function KanpaiRelationsDialog({ open, onClose, mediaId }) {
  const { language, t } = useI18n();
  const scale = useScale();
  const scrollbarTimerRef = useRef(null);
  const sectionTabsRef = useRef(null);
  const [media, setMedia] = useState(null);
  const [section, setSection] = useState('characters');
  const [selectedCharacter, setSelectedCharacter] = useState(null);
  const [characterDetails, setCharacterDetails] = useState(null);
  const [characterLoading, setCharacterLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => () => window.clearTimeout(scrollbarTimerRef.current), []);

  const handleBodyScroll = (event) => {
    const body = event.currentTarget;
    body.classList.add('is-scrolling');
    window.clearTimeout(scrollbarTimerRef.current);
    scrollbarTimerRef.current = window.setTimeout(() => body.classList.remove('is-scrolling'), 700);
  };

  useEffect(() => {
    if (!open || !mediaId) return undefined;
    let active = true;
    setMedia(null);
    setError('');
    setSection('characters');
    setSelectedCharacter(null);
    setCharacterDetails(null);
    setLoading(true);
    loadRelations(mediaId)
      .then((value) => { if (active) setMedia(value); })
      .catch((requestError) => { if (active) setError(String(requestError?.message || requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, mediaId, retry]);

  useEffect(() => {
    if (!open || section !== 'characters' || !selectedCharacter?.id) return undefined;
    let active = true;
    setCharacterDetails(null);
    setCharacterLoading(true);
    kanpaiSession.request(`/characters/${encodeURIComponent(selectedCharacter.id)}`)
      .then((response) => { if (active) setCharacterDetails(response?.data || response || null); })
      .catch(() => {})
      .finally(() => { if (active) setCharacterLoading(false); });
    return () => { active = false; };
  }, [open, section, selectedCharacter?.id]);

  const relations = useMemo(() => relationRows(media, language, t), [media, language, t]);
  const selected = sections.find((item) => item.id === section) || sections[0];
  const SelectedIcon = selected.icon;
  const items = relations[section] || [];

  useEffect(() => {
    if (!open) return undefined;
    return attachHorizontalScrollFade(sectionTabsRef.current);
  }, [open]);

  useLayoutEffect(() => {
    revealHorizontalScrollItem(
      sectionTabsRef.current,
      sectionTabsRef.current?.querySelector('[aria-selected="true"]')
    );
  }, [section, open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      scale={scale}
      className="max-w-2xl h-[min(52rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] flex flex-col"
      bodyClassName="page-content-scroll balanced-scrollbar-gutter min-h-0 flex-1 overflow-y-auto"
      onBodyScroll={handleBodyScroll}
      bodyPaddingTop={12}
    >
      <div className="mb-4 flex shrink-0 items-center border-b border-border/70">
        <div ref={sectionTabsRef} className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-x-contain" role="tablist" aria-label={t('Relaciones de la obra')}>
          {sections.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              variant="ghost"
              size="sm"
              onClick={() => {
                setSection(id);
                setSelectedCharacter(null);
                setCharacterDetails(null);
              }}
              className={`h-auto shrink-0 rounded-none border-b-2 px-3 py-2 hover:bg-transparent ${section === id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground'}`}
            >
              <Icon className="mr-1.5 h-4 w-4" />{t(label)}
            </Button>
          ))}
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label={t('Cerrar')} className="h-10 w-10 shrink-0 rounded-md text-muted-foreground">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {loading && <div className="flex items-center justify-center py-10 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      {error && !loading && (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => setRetry((value) => value + 1)}>{t('Reintentar')}</Button>
        </div>
      )}
      {!loading && !error && section === 'characters' && selectedCharacter && (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-4">
            {(characterDetails?.image?.large || characterDetails?.image?.medium || selectedCharacter.image)
              ? <img src={characterDetails?.image?.large || characterDetails?.image?.medium || selectedCharacter.image} alt="" referrerPolicy="no-referrer" className="h-40 w-28 shrink-0 rounded-sm bg-black object-cover" />
              : <span className="grid h-40 w-28 shrink-0 place-items-center rounded-sm bg-secondary text-muted-foreground"><UserRound className="h-6 w-6" /></span>}
            <div className="min-w-0 pt-1">
              <h2 className="text-lg font-semibold leading-snug">{characterDetails?.name?.full || selectedCharacter.name}</h2>
              {selectedCharacter.detail && <p className="mt-2 text-sm text-muted-foreground">{selectedCharacter.detail}</p>}
              {characterDetails?.name?.native && characterDetails.name.native !== selectedCharacter.name && (
                <p className="mt-1 text-sm text-muted-foreground">{characterDetails.name.native}</p>
              )}
              {characterDetails?.birth_date && (
                <p className="mt-2 text-sm text-muted-foreground">{t('Cumpleaños')}: {characterDetails.birth_date}</p>
              )}
              {typeof characterDetails?.favorites_count === 'number' && (
                <p className="mt-1 text-sm text-muted-foreground">{t('Favoritos')}: {new Intl.NumberFormat(language).format(characterDetails.favorites_count)}</p>
              )}
              {characterLoading && <p className="mt-2 text-xs text-muted-foreground">{t('Cargando')}…</p>}
              {selectedCharacter.url && (
                <a href={selectedCharacter.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                  <ExternalLink className="h-3.5 w-3.5" />{t('Ver en KanpaiWiki')}
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {!loading && !error && !items.length && <p className="py-8 text-center text-sm text-muted-foreground">{t('No hay datos registrados en KanpaiWiki.')}</p>}
      {!loading && !error && !!items.length && !(section === 'characters' && selectedCharacter) && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4" role="tabpanel" aria-label={t(selected.label)}>
          {items.map((item, index) => {
            const content = (
              <>
                {item.image
                  ? <img src={item.image} alt="" referrerPolicy="no-referrer" className="w-full aspect-[2/3] rounded-sm bg-black object-cover" />
                  : <span className="grid w-full aspect-[2/3] place-items-center rounded-sm bg-secondary text-muted-foreground"><SelectedIcon className="h-6 w-6" /></span>}
                <span className="block truncate text-xs font-medium">{item.name}</span>
                {item.detail && (
                  <span className="block truncate text-muted-foreground" style={{ fontSize: fontPx(11, scale, 9) }}>
                    {item.detail}
                  </span>
                )}
                {item.url && (
                  <span className="sr-only">{t('Ver en KanpaiWiki')}</span>
                )}
              </>
            );
            const className = 'group flex min-w-0 flex-col gap-1.5 text-left hover:text-primary';
            return section === 'characters'
              ? <button key={`${item.id || item.name}-${index}`} type="button" onClick={() => setSelectedCharacter(item)} className={className}>{content}</button>
              : item.url
                ? <a key={`${item.id || item.name}-${index}`} href={item.url} target="_blank" rel="noreferrer" className={className}>{content}</a>
                : <div key={`${item.id || item.name}-${index}`} className={className}>{content}</div>;
          })}
        </div>
      )}
    </Dialog>
  );
}
