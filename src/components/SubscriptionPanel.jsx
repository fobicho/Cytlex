import { useState, useSyncExternalStore } from 'react';
import { Check, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { useToast } from './Toast.jsx';
import { billing, getBillingErrorMessage } from '../lib/billing.js';
import { cloudSync } from '../lib/cloudSync.js';
import { useI18n } from '../lib/i18n.js';

const PLANS = [
  { id: 'monthly', label: 'Mensual', price: 2000, period: 'al mes' },
  { id: 'annual', label: 'Anual', price: 15000, period: 'al año' },
];
const ANNUAL_SAVINGS = PLANS[0].price * 12 - PLANS[1].price;

const COMPARISON = [
  { feature: 'Biblioteca, lector, categorías y extensiones', free: true, plus: true },
  { feature: 'Seguimiento con AniList y Comick', free: true, plus: true },
  { feature: 'Descargar capítulos para leer sin conexión', free: true, plus: true },
  { feature: 'Respaldo manual de tus datos', free: true, plus: true },
  { feature: 'Temas premium', free: false, plus: { included: true, detail: 'Incluye Matrix' } },
  { feature: 'Sincronización remota entre dispositivos', free: false, plus: { included: true, detail: 'Biblioteca, progreso, categorías, extensiones y algunos ajustes' } },
  { feature: 'Añadir todos los capítulos de un manga a Descargas en una acción', free: false, plus: true },
  { feature: 'Descargas simultáneas', free: '1 capítulo a la vez', plus: 'Configurable: 5, 10 o 30' },
  { feature: 'Dónde se guardan las descargas', free: 'En este navegador', plus: 'En este navegador' },
];

function formatCLP(value) {
  return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);
}

export default function SubscriptionPanel({ onGoToAccount }) {
  const { t } = useI18n();
  const account = useSyncExternalStore(cloudSync.subscribe, cloudSync.getState, cloudSync.getState);
  const subscription = useSyncExternalStore(billing.subscribe, billing.getState, billing.getState);
  const { toast } = useToast();
  const [busyPlan, setBusyPlan] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);

  const choosePlan = async (plan) => {
    const availableScreen = window.screen;
    const screenWidth = availableScreen.availWidth || window.innerWidth;
    const screenHeight = availableScreen.availHeight || window.innerHeight;
    const popupWidth = Math.round(Math.min(1600, screenWidth * 0.9));
    const popupHeight = Math.round(Math.min(950, screenHeight * 0.9));
    const popupLeft = Math.round((availableScreen.availLeft || 0) + (screenWidth - popupWidth) / 2);
    const popupTop = Math.round((availableScreen.availTop || 0) + (screenHeight - popupHeight) / 2);
    const popupFeatures = `popup=yes,width=${popupWidth},height=${popupHeight},left=${popupLeft},top=${popupTop},resizable=yes,scrollbars=yes`;
    const paymentWindow = window.open('', '_blank', popupFeatures);
    if (!paymentWindow) {
      toast({
        title: t('Permite las ventanas emergentes'),
        description: t('Tu navegador bloqueó la ventana de pago. Permite ventanas emergentes para Cytlex y vuelve a intentarlo.'),
        variant: 'error',
      });
      return;
    }

    paymentWindow.opener = null;
    paymentWindow.document.title = t('Conectando con Mercado Pago…');
    paymentWindow.document.body.textContent = t('Conectando con Mercado Pago…');
    setBusyPlan(plan);
    try {
      const result = await billing.checkout(plan);
      if (!result.checkoutUrl) throw new Error(t('Mercado Pago no devolvió un enlace de pago.'));
      paymentWindow.location.replace(result.checkoutUrl);
    } catch (error) {
      paymentWindow.close();
      toast({ title: t('No se pudo iniciar el pago'), description: getBillingErrorMessage(error, t), variant: 'error' });
    } finally {
      setBusyPlan('');
    }
  };

  const cancelSubscription = async () => {
    setBusyPlan('cancel');
    try {
      await billing.cancel();
      setCancelOpen(false);
      toast({ title: t('Suscripción actualizada'), variant: 'success' });
    } catch (error) {
      toast({ title: t('No se pudo cancelar la suscripción'), description: getBillingErrorMessage(error, t), variant: 'error' });
    } finally {
      setBusyPlan('');
    }
  };

  const activePlan = PLANS.find((plan) => plan.id === subscription.plan);
  const cancelled = ['cancelled', 'canceled'].includes(subscription.status);
  const paymentConfirmationPending = subscription.status === 'authorized' && !subscription.active;
  const displayedDate = cancelled ? subscription.paidThroughAt || subscription.nextPaymentAt : subscription.nextPaymentAt;
  const nextPayment = displayedDate
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(displayedDate))
    : '';
  const renderComparisonValue = (value) => {
    if (typeof value === 'string') return t(value);
    const included = typeof value === 'boolean' ? value : value.included;
    const symbol = (
      <span role="img" aria-label={t(included ? 'Incluido' : 'No incluido')} className={included ? 'text-primary' : 'text-muted-foreground/70'}>
        {included ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <X className="h-4 w-4" strokeWidth={2.5} />}
      </span>
    );
    return typeof value === 'boolean'
      ? symbol
      : <span className="inline-flex min-w-0 items-start gap-2">{symbol}<span className="min-w-0">{t(value.detail)}</span></span>;
  };

  return (
    <div className="plus-page w-full space-y-5 text-card-foreground">
      <section className="plus-offer" aria-labelledby="subscription-plan-title">
        <div className="plus-offer__heading">
          <div>
            <h2 id="subscription-plan-title">{t('Tu suscripción')}</h2>
            {account.email && <p>{account.email}</p>}
          </div>
          {account.email && (
            <Button type="button" variant="ghost" size="sm" className="plus-refresh" disabled={subscription.loading} onClick={() => void billing.refresh()}>
              {subscription.loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              {t('Actualizar estado')}
            </Button>
          )}
        </div>
        {subscription.loading && subscription.status === 'unknown' ? (
          <p className="plus-status" role="status">{t('Consultando suscripción…')}</p>
        ) : subscription.active ? (
          <div className="plus-status plus-status--active">
            <div>
              <p className="plus-status__title">{t('Plan {plan}', { plan: t(activePlan?.label || 'Suscripción activa') })}</p>
              {account.email && <p className="plus-status__email">{account.email}</p>}
              <p className="plus-status__description">
                {cancelled
                  ? t('Cancelada · acceso hasta {date}', { date: nextPayment || t('el final del período') })
                  : t('Activa · próximo cobro {date}', { date: nextPayment || t('según el ciclo del plan') })}
              </p>
            </div>
            {!cancelled && (
              <Button type="button" variant="outline" size="sm" disabled={subscription.loading} onClick={() => setCancelOpen(true)}>
                {t('Cancelar suscripción')}
              </Button>
            )}
          </div>
        ) : paymentConfirmationPending ? (
          <div className="plus-status">
            <p className="plus-status__description">
              {t('Mercado Pago autorizó la suscripción. Cytlex está esperando la confirmación del primer pago.')}
            </p>
            <Button type="button" variant="outline" size="sm" disabled={subscription.loading} onClick={() => setCancelOpen(true)}>
              {t('Cancelar suscripción')}
            </Button>
          </div>
        ) : (
          <>
            {!account.email && (
              <div className="plus-sign-in">
                <p className="plus-sign-in__copy">
                  {account.configured
                    ? t('Inicia sesión en Cuenta para suscribirte o administrar Cytlex Plus.')
                    : t('La suscripción estará disponible cuando se configure una cuenta de Cytlex.')}
                </p>
                {account.configured && (
                  <Button type="button" variant="outline" size="sm" className="plus-plan-option__button plus-plan-option__button--outline" onClick={onGoToAccount}>
                    {t('Ir a Cuenta')}
                  </Button>
                )}
              </div>
            )}
            <div className="plus-plan-grid">
              {PLANS.map((plan) => (
                <div key={plan.id} className={`plus-plan-option${plan.id === 'annual' ? ' plus-plan-option--annual' : ''}`}>
                  <div>
                    <p className="plus-plan-option__label">{t(plan.label)}</p>
                    <div className="plus-plan-option__price-row">
                      <p className="plus-plan-option__price">{formatCLP(plan.price)}</p>
                      {plan.id === 'annual' && ANNUAL_SAVINGS > 0 && (
                        <p className="plus-plan-option__savings">{t('Ahorras {amount} al año', { amount: formatCLP(ANNUAL_SAVINGS) })}</p>
                      )}
                    </div>
                    <p className="plus-plan-option__period">{t(plan.period)}</p>
                  </div>
                  {account.email && (
                    <Button type="button" size="sm" className="plus-plan-option__button" disabled={!subscription.available || subscription.loading || !!busyPlan} onClick={() => void choosePlan(plan.id)}>
                      {busyPlan === plan.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                      {t('Suscribirme')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {account.email && !subscription.available && !subscription.loading && (
              <p className="plus-billing-note" role="status">
                {t('La facturación aún no está disponible en este entorno.')}
              </p>
            )}
          </>
        )}

        {subscription.error && <p className="plus-error" role="alert">{getBillingErrorMessage({ message: subscription.error }, t)}</p>}
      </section>

      <section className="plus-comparison" aria-labelledby="subscription-comparison-title">
        <div className="plus-comparison__heading">
          <h2 id="subscription-comparison-title">{t('Compara lo que incluye cada plan.')}</h2>
        </div>
        <div className="plus-comparison__table">
          <div className="plus-comparison__column-head">
            <span>{t('Función')}</span>
            <span>{t('Free')}</span>
            <span>{t('Plus')}</span>
          </div>
          <dl className="plus-comparison__rows">
            {COMPARISON.map(({ feature, free, plus }) => (
              <div key={feature} className="plus-comparison__row">
                <dt>{t(feature)}</dt>
                <dd className="plus-comparison__value">
                  <span className="plus-comparison__mobile-label">{t('Free')}</span>
                  {renderComparisonValue(free)}
                </dd>
                <dd className="plus-comparison__value plus-comparison__value--plus">
                  <span className="plus-comparison__mobile-label">{t('Plus')}</span>
                  {renderComparisonValue(plus)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Dialog open={cancelOpen} onClose={() => { if (busyPlan !== 'cancel') setCancelOpen(false); }} title={t('Cancelar suscripción')} description={t('Se detendrán los cobros recurrentes. El acceso puede mantenerse hasta la fecha de renovación indicada por Mercado Pago.')} hideDivider bodyClassName="pb-5">
        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
          <Button type="button" variant="outline" disabled={busyPlan === 'cancel'} onClick={() => setCancelOpen(false)}>{t('Volver')}</Button>
          <Button type="button" variant="destructive" disabled={busyPlan === 'cancel'} onClick={() => void cancelSubscription()}>
            {busyPlan === 'cancel' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}{t('Confirmar cancelación')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
