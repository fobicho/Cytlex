import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Eye, EyeOff, LogOut, RefreshCw } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { Input } from './ui/input.jsx';
import { cloudSync } from '../lib/cloudSync.js';
import { useI18n } from '../lib/i18n.js';
import { useScale, fontPx } from '../lib/useScale.js';
import { cn } from '../lib/utils.js';
import BackupProgress from './BackupProgress.jsx';
import { Dialog } from './ui/dialog.jsx';

const STATUS_LABELS = {
  loading: 'Conectando…',
  syncing: 'Sincronizando datos…',
  saving: 'Guardando cambios…',
  synced: 'Sincronizado',
  connected: 'Conectado',
  'local-pending': 'Hay cambios pendientes de sincronizar',
  error: 'Error de sincronización',
  'needs-choice': 'Elige cómo combinar los datos',
  'age-confirmation': 'Confirmación de edad pendiente',
  'signed-out': 'Sin vincular',
  unconfigured: 'Falta configurar Supabase'
};

const PENDING_SIGNUP_EMAIL_KEY = 'cytlex:pending-signup-email:v1';
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || '';
const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let turnstileScriptPromise;

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    let script = document.querySelector(`script[src="${TURNSTILE_SCRIPT_URL}"]`);
    const onLoad = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile unavailable'));
    const onError = () => reject(new Error('Turnstile failed to load'));
    if (!script) {
      script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
    }
  }).catch((error) => {
    turnstileScriptPromise = null;
    throw error;
  });
  return turnstileScriptPromise;
}

function TurnstileWidget({ siteKey, onToken, onError }) {
  const containerRef = useRef(null);
  useEffect(() => {
    let active = true;
    let widgetId;
    loadTurnstileScript().then((turnstile) => {
      if (!active || !containerRef.current) return;
      widgetId = turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: 'auto',
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': () => { onToken(''); onError(); }
      });
    }).catch(() => { if (active) onError(); });
    return () => {
      active = false;
      onToken('');
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey, onToken, onError]);
  return <div ref={containerRef} className="min-h-[65px]" aria-label="Cloudflare Turnstile" />;
}

function readPendingSignupEmail() {
  try { return localStorage.getItem(PENDING_SIGNUP_EMAIL_KEY) || ''; } catch { return ''; }
}

function savePendingSignupEmail(email) {
  try { localStorage.setItem(PENDING_SIGNUP_EMAIL_KEY, email); } catch { /* Storage may be unavailable. */ }
}

function clearPendingSignupEmail() {
  try { localStorage.removeItem(PENDING_SIGNUP_EMAIL_KEY); } catch { /* Storage may be unavailable. */ }
}

function ChangeSummary({ groups, t, scale }) {
  if (!groups?.length) return null;
  return (
    <ul className="min-w-0 space-y-2" style={{ fontSize: fontPx(13, scale, 12), lineHeight: 1.45 }}>
      {groups.map((group) => (
        <li key={group.label} className="min-w-0 break-words [overflow-wrap:anywhere]">
          <p className="font-medium" style={{ fontSize: fontPx(14, scale, 13), lineHeight: 1.35 }}>{t(group.label)}{group.count > 0 ? ` · ${group.count}` : ''}</p>
          {group.message ? (
            <p className="ml-3 mt-1 text-muted-foreground">{t(group.message)}</p>
          ) : group.items.length > 0 ? (
            <ul className="ml-3 mt-1 min-w-0 space-y-1 text-muted-foreground">
              {group.items.map((item, index) => (
                <li key={`${item.action}-${item.name}-${index}`}>
                  {item.action ? `${t(item.action)}: ` : ''}
                  {group.label === 'Ajustes'
                    ? t(item.name)
                    : group.label === 'Progreso de lectura'
                      ? t(item.count === 1 ? '1 capítulo' : '{count} capítulos', { count: item.count })
                      : item.name}
                  {item.fields?.length > 0 && <span className="ml-1">({t('Campos')}: {item.fields.join(', ')})</span>}
                </li>
              ))}
              {group.more > 0 && <li>{t('+{count} más', { count: group.more })}</li>}
            </ul>
          ) : (
            <p className="ml-3 mt-1 text-muted-foreground">{t('{count} capítulos con diferencias', { count: group.count })}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function CloudSyncPanel({ authMode, onAuthModeChange, onChangePassword }) {
  const { t } = useI18n();
  const scale = useScale();
  const state = useSyncExternalStore(cloudSync.subscribe, cloudSync.getState, cloudSync.getState);
  const [initialPendingEmail] = useState(readPendingSignupEmail);
  const manualSyncRef = useRef(false);
  useEffect(() => () => {
    if (manualSyncRef.current) cloudSync.cancelAccountViewSync();
  }, []);
  const [mode, setMode] = useState(initialPendingEmail ? 'verify' : 'signin');
  const requestedAuthMode = useRef(authMode);
  const [email, setEmail] = useState(initialPendingEmail);
  const [verificationCode, setVerificationCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const passwordInputRef = useRef(null);
  const passwordToggleRef = useRef(null);
  const confirmationInputRef = useRef(null);
  const confirmationToggleRef = useRef(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [captchaError, setCaptchaError] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [choiceConfirmation, setChoiceConfirmation] = useState(null);
  const [showSyncPreview, setShowSyncPreview] = useState(false);
  useEffect(() => { if (state.status !== 'needs-choice') setChoiceConfirmation(null); }, [state.status]);
  const panelPadding = state.email ? 'p-2 sm:p-3' : 'p-4 sm:p-5';
  const passwordRequirements = [
    { label: 'Entre 8 y 30 caracteres', met: password.length >= 8 && password.length <= 30 },
    { label: 'Al menos una letra mayúscula', met: /\p{Lu}/u.test(password) },
    { label: 'Al menos un símbolo', met: /[\p{P}\p{S}]/u.test(password) }
  ];
  const validSignupPassword = passwordRequirements.every((requirement) => requirement.met);
  const setCaptchaTokenStable = useCallback((token) => setCaptchaToken(token), []);
  const setCaptchaErrorStable = useCallback(() => setCaptchaError(true), []);
  const resetCaptcha = useCallback(() => {
    setCaptchaToken('');
    setCaptchaError(false);
    setCaptchaVersion((version) => version + 1);
  }, []);
  useEffect(() => {
    if (!authMode || requestedAuthMode.current === authMode) return;
    requestedAuthMode.current = authMode;
    setMode(authMode);
    setPassword('');
    setConfirmPassword('');
    setVerificationCode('');
    setShowPassword(false);
    setShowConfirmation(false);
    setFormError('');
    setMessage('');
  }, [authMode]);
  useEffect(() => {
    if (initialPendingEmail) {
      requestedAuthMode.current = 'signup';
      onAuthModeChange?.('signup');
    }
  }, [initialPendingEmail, onAuthModeChange]);
  const submit = async (event) => {
    event.preventDefault();
    if (mode === 'verify' && !/^\d{6}$/.test(verificationCode.trim())) {
      setFormError(t('Ingresa el código de 6 dígitos.'));
      return;
    }
    if (mode === 'signup' && !validSignupPassword) {
      setFormError(t('La contraseña debe cumplir todos los requisitos.'));
      return;
    }
    if (mode === 'signup' && password !== confirmPassword) {
      setFormError(t('Las contraseñas no coinciden.'));
      return;
    }
    if (mode !== 'verify' && !captchaToken) {
      setFormError(t('Completa la verificación anti-bots antes de continuar.'));
      return;
    }
    setBusy(true);
    setMessage('');
    setFormError('');
    try {
      if (mode === 'verify') {
        await cloudSync.verifySignupOtp(email.trim(), verificationCode.trim());
        clearPendingSignupEmail();
        setVerificationCode('');
        setMessage(t('Correo verificado. La cuenta está lista.'));
      } else if (mode === 'signup') {
        const hasSession = await cloudSync.signUp(email.trim(), password, captchaToken);
        if (hasSession) {
          clearPendingSignupEmail();
          setMessage(t('Cuenta creada. Preparando sincronización…'));
        } else {
          savePendingSignupEmail(email.trim());
          setMode('verify');
          setMessage(t('Te enviamos un código de verificación. Revisa tu correo.'));
        }
      } else {
        try {
          await cloudSync.signIn(email.trim(), password, captchaToken);
          clearPendingSignupEmail();
        } catch (error) {
          if (error.code !== 'email_not_confirmed') throw error;
          savePendingSignupEmail(email.trim());
          setVerificationCode('');
          setMode('verify');
          setMessage(t('La cuenta aún no está verificada. Ingresa el código que enviamos a tu correo.'));
        }
      }
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmation(false);
    } catch (error) {
      setFormError(error.message?.toLowerCase() === 'invalid login credentials'
        ? t('Credenciales de inicio de sesión no válidas.')
        : error.message || t('No se pudo conectar con la cuenta.'));
    } finally {
      if (mode !== 'verify') resetCaptcha();
      setBusy(false);
    }
  };

  const changeMode = () => {
    const nextMode = mode === 'signup' ? 'signin' : 'signup';
    setMode(nextMode);
    onAuthModeChange?.(nextMode);
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setVerificationCode('');
    setShowPassword(false);
    setShowConfirmation(false);
    setFormError('');
    setMessage('');
  };

  const resendSignupCode = async () => {
    setBusy(true);
    setFormError('');
    setMessage('');
    try {
      await cloudSync.resendSignupOtp(email.trim());
      setMessage(t('Te enviamos un código de verificación. Revisa tu correo.'));
    } catch (error) {
      setFormError(error.message || t('No se pudo conectar con la cuenta.'));
    } finally {
      setBusy(false);
    }
  };

  const cancelVerification = () => {
    clearPendingSignupEmail();
    setMode('signup');
    onAuthModeChange?.('signup');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setVerificationCode('');
    setShowPassword(false);
    setShowConfirmation(false);
    setFormError('');
    setMessage('');
  };

  const status = t(STATUS_LABELS[state.status] || 'Estado de sincronización desconocido');
  const statusDot = {
    synced: 'bg-emerald-500',
    connected: 'bg-emerald-500',
    loading: 'bg-amber-500',
    syncing: 'bg-amber-500',
    saving: 'bg-amber-500',
    'local-pending': 'bg-amber-500',
    'needs-choice': 'bg-amber-500',
    'age-confirmation': 'bg-amber-500',
    error: 'bg-destructive'
  }[state.status] || 'bg-muted-foreground';

  return (
    <section className={cn('w-full rounded-none border border-border bg-card text-card-foreground', panelPadding)} aria-labelledby="cloud-sync-title">
      <h2 id="cloud-sync-title" className="sr-only">{t('Cuenta y sincronización')}</h2>

      {!state.configured ? (
        <p className="rounded-none border border-border bg-background p-3 text-sm text-muted-foreground">
          {t('Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY para activar las cuentas.')}
        </p>
      ) : state.email ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary ring-1 ring-inset ring-primary/20">
                {state.email.slice(0, 1)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{state.email}</p>
                <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground" role="status">
                  <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', statusDot)} />
                  <span className="min-w-0">{status}</span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
              <Button type="button" size="sm" className="max-sm:flex-1" disabled={busy || state.status === 'loading' || state.status === 'syncing' || (state.status === 'needs-choice' && showSyncPreview) || state.status === 'age-confirmation' || Boolean(state.restoreProgress)} onClick={() => { manualSyncRef.current = true; setShowSyncPreview(true); setFormError(''); if (state.pendingChoice) return; setBusy(true); void cloudSync.syncNow().catch((error) => setFormError(error.message)).finally(() => setBusy(false)); }}>
                <RefreshCw className={cn('mr-2 h-4 w-4', busy && 'animate-spin')} aria-hidden="true" />
                {t('Sincronizar ahora')}
              </Button>
              {onChangePassword && (
                <Button type="button" variant="outline" size="sm" className="max-sm:flex-1" onClick={onChangePassword}>
                  {t('Cambiar contraseña')}
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" className="gap-2 text-destructive hover:bg-destructive/10 hover:text-destructive max-sm:flex-1" title="Cerrar sesión" aria-label="Cerrar sesión" disabled={busy} onClick={() => { setBusy(true); void cloudSync.signOut().catch((error) => setFormError(error.message)).finally(() => setBusy(false)); }}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{t('Cerrar sesión')}</span>
              </Button>
            </div>
          </div>

          <BackupProgress progress={state.restoreProgress} scale={scale} compact />

          <Dialog open={Boolean(choiceConfirmation)} onClose={() => setChoiceConfirmation(null)}
            title={choiceConfirmation === 'cloud' ? 'Cargar datos de la cuenta' : 'Guardar datos en tu cuenta'}
            description={choiceConfirmation === 'cloud'
              ? 'La biblioteca, el progreso, las categorías, las extensiones y los ajustes de este dispositivo se reemplazarán con los datos de tu cuenta.'
              : 'La biblioteca, el progreso, las categorías, las extensiones y los ajustes de tu cuenta se reemplazarán con los datos de este dispositivo.'}
            hideDivider bodyClassName="pb-6" scrollableBody={false} scale={scale}>
            <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => setChoiceConfirmation(null)}>{t('Cancelar')}</Button>
              <Button type="button" onClick={() => {
                const choice = choiceConfirmation;
                setChoiceConfirmation(null);
                manualSyncRef.current = false;
                setBusy(true);
                void cloudSync.resolveInitialChoice(choice).catch((error) => setFormError(error.message)).finally(() => setBusy(false));
              }}>{choiceConfirmation === 'cloud' ? t('Cargar datos') : t('Guardar datos')}</Button>
            </div>
          </Dialog>

          {showSyncPreview && state.status === 'needs-choice' && state.pendingChoice && (
            <div className="space-y-3 rounded-none border border-primary/30 bg-primary/5 p-3 text-sm">
              <p className="text-sm font-medium">{t(state.pendingChoice.localChanges?.length ? 'Hay cambios distintos en este dispositivo y en tu cuenta' : 'No se encontraron diferencias visibles entre este dispositivo y tu cuenta.')}</p>
              {state.pendingChoice.localChanges?.length > 0 && <p className="text-muted-foreground">{t('Cambios que se aplicarían al cargar los datos de la cuenta en este dispositivo:')}</p>}
              <ChangeSummary groups={state.pendingChoice.localChanges} t={t} scale={scale} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setChoiceConfirmation('cloud')}>
                  {t('Cargar datos')}
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => setChoiceConfirmation('backup')}>
                  {t('Guardar datos')}
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { setShowSyncPreview(false); manualSyncRef.current = false; void cloudSync.resolveInitialChoice('cancel'); }}>
                  {t('Cancelar')}
                </Button>
              </div>
            </div>
          )}

          {(state.warning || state.error) && (
            <p className={cn('rounded-none border p-3 text-sm', state.error ? 'border-destructive/40 text-destructive' : 'border-border text-muted-foreground')} role={state.error ? 'alert' : 'status'}>
              {state.error || state.warning}
            </p>
          )}

        </div>
      ) : (
        <form className="cloud-auth-form w-full space-y-3" onSubmit={submit}>
          {mode === 'verify' ? (
            <div className="space-y-1.5 text-sm">
              <span className="block">{t('Correo electrónico')}</span>
              <p className="text-foreground">{email}</p>
            </div>
          ) : (
            <label className="block space-y-1.5 text-sm">
              <span>{t('Correo electrónico')}</span>
              <Input className="cloud-auth-input" type="email" autoComplete="email" required disabled={busy} value={email} onChange={(event) => { setEmail(event.target.value); setFormError(''); }} />
            </label>
          )}
          {mode === 'verify' ? (
            <label className="block space-y-1.5 text-sm">
              <span>{t('Código de verificación')}</span>
              <Input className="cloud-auth-input tracking-[0.35em]" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} value={verificationCode} onChange={(event) => { setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setFormError(''); }} aria-describedby={formError ? 'cloud-auth-error' : undefined} />
            </label>
          ) : <label className="block space-y-1.5 text-sm">
            <span>{t('Contraseña')}</span>
            <span className="relative block">
              <Input ref={passwordInputRef} type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : undefined} maxLength={mode === 'signup' ? 30 : undefined} required disabled={busy} value={password} onChange={(event) => { setPassword(event.target.value); setFormError(''); }} onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); passwordToggleRef.current?.focus(); } }} aria-describedby={mode === 'signup' ? 'cloud-auth-password-help cloud-auth-password-requirements' : 'cloud-auth-password-help'} className="cloud-auth-input pr-11" />
              <button ref={passwordToggleRef} type="button" tabIndex={-1} aria-label={t(showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña')} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)} onKeyDown={(event) => { if (event.key === 'ArrowUp' || event.key === 'Escape') { event.preventDefault(); passwordInputRef.current?.focus(); } }} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </span>
            {mode === 'signup' && <ul id="cloud-auth-password-requirements" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-label={t('Requisitos de contraseña')}>
              {passwordRequirements.map(({ label, met }) => (
                <li key={label} className={cn('flex items-center gap-2', met && 'text-primary')}>
                  <span aria-hidden="true" className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current">{met && <Check size={10} strokeWidth={2.5} />}</span>
                  <span>{t(label)}</span>
                  <span className="sr-only">{t(met ? 'Cumplido' : 'Pendiente')}</span>
                </li>
              ))}
            </ul>}
            <span id="cloud-auth-password-help" className="sr-only">{t('Presiona flecha abajo para acceder al control de visibilidad de la contraseña.')}</span>
          </label>}
          {mode === 'signup' && (
            <label className="block space-y-1.5 text-sm">
              <span>{t('Confirmar contraseña')}</span>
              <span className="relative block">
                <Input ref={confirmationInputRef} type={showConfirmation ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={30} required disabled={busy} value={confirmPassword} onChange={(event) => { setConfirmPassword(event.target.value); setFormError(''); }} onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); confirmationToggleRef.current?.focus(); } }} className="cloud-auth-input pr-11" aria-invalid={!!formError && password !== confirmPassword} aria-describedby={formError ? 'cloud-auth-error cloud-auth-confirmation-help' : 'cloud-auth-confirmation-help'} />
                <button ref={confirmationToggleRef} type="button" tabIndex={-1} aria-label={t(showConfirmation ? 'Ocultar confirmación de contraseña' : 'Mostrar confirmación de contraseña')} aria-pressed={showConfirmation} onClick={() => setShowConfirmation((value) => !value)} onKeyDown={(event) => { if (event.key === 'ArrowUp' || event.key === 'Escape') { event.preventDefault(); confirmationInputRef.current?.focus(); } }} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                  {showConfirmation ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </span>
              <span id="cloud-auth-confirmation-help" className="sr-only">{t('Presiona flecha abajo para acceder al control de visibilidad de la contraseña.')}</span>
            </label>
          )}
          {mode !== 'verify' && (
            TURNSTILE_SITE_KEY ? (
              <div className="space-y-1">
                <TurnstileWidget
                  key={captchaVersion}
                  siteKey={TURNSTILE_SITE_KEY}
                  onToken={setCaptchaTokenStable}
                  onError={setCaptchaErrorStable}
                />
                {captchaError && <p className="text-sm text-destructive" role="alert">{t('No se pudo cargar la verificación anti-bots. Recarga la página e inténtalo de nuevo.')}</p>}
              </div>
            ) : (
              <p className="text-sm text-destructive" role="alert">{t('Falta configurar VITE_TURNSTILE_SITE_KEY para proteger el acceso a la cuenta.')}</p>
            )
          )}
          {formError && <p id="cloud-auth-error" className="text-sm text-destructive" role="alert">{formError}</p>}
          {message && <p className="text-sm text-muted-foreground" role="status">{message}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="submit" disabled={busy || (mode !== 'verify' && (!TURNSTILE_SITE_KEY || !captchaToken))}>
              {busy ? t('Conectando…') : mode === 'verify' ? t('Verificar correo') : mode === 'signup' ? t('Crear cuenta') : t('Iniciar sesión')}
            </Button>
            {mode === 'verify' ? (
              <>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void resendSignupCode()}>{t('Reenviar código')}</Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={cancelVerification}>{t('Cancelar y crear otra cuenta')}</Button>
              </>
            ) : !onAuthModeChange ? (
              <Button type="button" variant="ghost" disabled={busy} onClick={changeMode}>
                {mode === 'signup' ? t('Ya tengo una cuenta') : t('Crear cuenta')}
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </section>
  );
}
