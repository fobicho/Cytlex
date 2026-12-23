import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import CloudSyncPanel from '../components/CloudSyncPanel.jsx';
import SubrouteTabLabel from '../components/SubrouteTabLabel.jsx';
import { useI18n } from '../lib/i18n.js';
import { useScale, fontPx, px } from '../lib/useScale.js';
import { useLocation } from 'react-router-dom';
import { Check, Cloud, Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import { cloudSync } from '../lib/cloudSync.js';
import { Button } from '../components/ui/button.jsx';
import { Input } from '../components/ui/input.jsx';

function ChangePasswordForm({ onCancel }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const passwordInputRef = useRef(null);
  const passwordToggleRef = useRef(null);
  const confirmationInputRef = useRef(null);
  const confirmationToggleRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requirements = [
    password.length >= 8 && password.length <= 30,
    /\p{Lu}/u.test(password),
    /[\p{P}\p{S}]/u.test(password)
  ];
  const validPassword = requirements.every(Boolean);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!validPassword) {
      setError(t('La contraseña debe cumplir todos los requisitos.'));
      return;
    }
    if (password !== confirmation) {
      setError(t('Las contraseñas no coinciden.'));
      return;
    }

    setBusy(true);
    try {
      await cloudSync.updatePassword(password);
      setPassword('');
      setConfirmation('');
      setMessage(t('Contraseña actualizada.'));
    } catch (cause) {
      setError(cause.message || t('No se pudo cambiar la contraseña.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="w-full space-y-3 rounded-none border border-border bg-card p-4 text-card-foreground sm:p-5">
      <label className="block space-y-1.5 text-sm">
        <span>{t('Nueva contraseña')}</span>
        <span className="relative block">
          <Input ref={passwordInputRef} type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={30} required disabled={busy} value={password} onChange={(event) => { setPassword(event.target.value); setError(''); setMessage(''); }} onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); passwordToggleRef.current?.focus(); } }} className="pr-11" />
          <button ref={passwordToggleRef} type="button" tabIndex={-1} aria-label={t(showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña')} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} onKeyDown={(event) => { if (event.key === 'ArrowUp' || event.key === 'Escape') { event.preventDefault(); passwordInputRef.current?.focus(); } }} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </span>
      </label>
      <label className="block space-y-1.5 text-sm">
        <span>{t('Confirmar nueva contraseña')}</span>
        <span className="relative block">
          <Input ref={confirmationInputRef} type={showConfirmation ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={30} required disabled={busy} value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setError(''); setMessage(''); }} onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); confirmationToggleRef.current?.focus(); } }} className="pr-11" />
          <button ref={confirmationToggleRef} type="button" tabIndex={-1} aria-label={t(showConfirmation ? 'Ocultar confirmación de contraseña' : 'Mostrar confirmación de contraseña')} aria-pressed={showConfirmation} onClick={() => setShowConfirmation((visible) => !visible)} onKeyDown={(event) => { if (event.key === 'ArrowUp' || event.key === 'Escape') { event.preventDefault(); confirmationInputRef.current?.focus(); } }} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            {showConfirmation ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </span>
      </label>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={t('Requisitos de contraseña')}>
        {['Entre 8 y 30 caracteres', 'Al menos una letra mayúscula', 'Al menos un símbolo'].map((label, index) => (
          <li key={label} className={`flex items-center gap-2 ${requirements[index] ? 'text-primary' : ''}`}>
            <span aria-hidden="true" className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-current">
              {requirements[index] && <Check size={10} strokeWidth={2.5} />}
            </span>
            <span>{t(label)}</span>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {message && <p className="text-sm text-primary" role="status">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !validPassword}>
          {busy ? t('Actualizando…') : t('Cambiar contraseña')}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          {t('Cancelar')}
        </Button>
      </div>
    </form>
  );
}

function AccountBenefits() {
  const { t } = useI18n();
  const benefits = [
    { icon: RefreshCw, label: 'Sincroniza tu biblioteca, categorías y progreso de lectura entre dispositivos.' },
    { icon: Cloud, label: 'Guarda un respaldo en la nube de tus datos de Cytlex.' },
    { icon: ShieldCheck, label: 'Solo se sincroniza lo necesario: descargas y credenciales permanecen en tu dispositivo.' }
  ];
  return (
    <section aria-labelledby="account-benefits-title" className="border border-border bg-card px-4 py-2 text-card-foreground sm:px-5 sm:py-3">
      <h2 id="account-benefits-title" className="text-sm font-medium">{t('¿Por qué crear una cuenta?')}</h2>
      <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
        {benefits.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-start gap-2">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(label)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Account() {
  const { t } = useI18n();
  const location = useLocation();
  const scale = useScale();
  const syncState = useSyncExternalStore(cloudSync.subscribe, cloudSync.getState, cloudSync.getState);
  const signedIn = Boolean(syncState.email);
  const requestedTab = new URLSearchParams(location.search).get('tab');
  const [authMode, setAuthMode] = useState(requestedTab === 'signup' ? 'signup' : 'signin');
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const authTabs = [
    { id: 'signin', label: 'Iniciar sesión' },
    { id: 'signup', label: 'Crear cuenta' }
  ];
  const tabs = signedIn ? [{ id: 'profile', label: 'Perfil' }] : authTabs;

  useEffect(() => {
    if (requestedTab === 'signin' || requestedTab === 'signup') setAuthMode(requestedTab);
  }, [requestedTab]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="relative w-full min-w-0 shrink-0 bg-sidebar">
        <nav
          className="flex w-full min-w-0 items-center overflow-x-auto overscroll-x-contain whitespace-nowrap no-scrollbar"
          aria-label={t('Cuenta')}
          style={{
            gap: px(24, scale, 16),
            minHeight: px(38, scale, 34),
            paddingLeft: px(16, scale, 12),
            paddingRight: px(16, scale, 12)
          }}
        >
          {tabs.map(({ id, label }) => {
            const active = (signedIn ? 'profile' : authMode) === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => { if (!signedIn) setAuthMode(id); }}
                className="group relative shrink-0 p-0 transition-colors"
                style={{ fontSize: fontPx(14, scale) }}
              >
                <SubrouteTabLabel active={active}>{t(label)}</SubrouteTabLabel>
              </button>
            );
          })}
        </nav>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 border-b border-border/70" />
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain">
        <div className="flex min-h-full w-full flex-col px-4 py-3 sm:px-5 sm:py-4">
          <div className="space-y-4">
            <CloudSyncPanel
              authMode={authMode}
              onAuthModeChange={setAuthMode}
              onChangePassword={() => setShowPasswordForm(true)}
            />
            {signedIn && showPasswordForm && <ChangePasswordForm onCancel={() => setShowPasswordForm(false)} />}
          </div>
          {!signedIn && authMode === 'signup' && (
            <div className="mt-auto pt-6">
              <AccountBenefits />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
