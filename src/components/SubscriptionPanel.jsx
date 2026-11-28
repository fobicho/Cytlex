import { useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { Dialog } from './ui/dialog.jsx';
import { useToast } from './Toast.jsx';
import { billing } from '../lib/billing.js';
import { cloudSync } from '../lib/cloudSync.js';
import { useI18n } from '../lib/i18n.js';

const PLANS = [
  { id: 'monthly', label: 'Mensual', price: 2000, period: 'al mes' },
  { id: 'annual', label: 'Anual', price: 15000, period: 'al año' },
];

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

export default function SubscriptionPanel() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const account = useSyncExternalStore(cloudSync.subscribe, cloudSync.getState, cloudSync.getState);
  const subscription = useSyncExternalStore(billing.subscribe, billing.getState, billing.getState);
  const { toast } = useToast();
  const [busyPlan, setBusyPlan] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);

  const choosePlan = async (plan) => {
    setBusyPlan(plan);
    try {
      const result = await billing.checkout(plan);
      if (!result.checkoutUrl) throw new Error(t('Mercado Pago no devolvió un enlace de pago.'));
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      toast({ title: t('No se pudo iniciar el pago'), description: error.message, variant: 'error' });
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
      toast({ title: t('No se pudo cancelar la suscripción'), description: error.message, variant: 'error' });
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
    const included = value.included;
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
    <div className="w-full space-y-4 text-card-foreground">
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="subscription-title">
        <div>
          <h2 id="subscription-title" className="text-base font-semibold">{t('Cytlex Plus')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('Compara lo que incluye cada plan.')}</p>
        </div>

        <div className="mt-4 overflow-hidden border border-border/70 bg-background">
          <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(6rem,0.65fr)_minmax(8rem,0.9fr)] gap-3 border-b border-border/70 bg-card/60 px-3 py-2 text-xs font-semibold text-muted-foreground sm:grid sm:px-4">
            <span>{t('Función')}</span>
            <span>{t('Free')}</span>
            <span>{t('Plus')}</span>
          </div>
          <dl className="divide-y divide-border/70">
            {COMPARISON.map(({ feature, free, plus }) => (
              <div key={feature} className="grid grid-cols-2 gap-x-4 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(6rem,0.65fr)_minmax(8rem,0.9fr)] sm:items-center sm:gap-3 sm:px-4">
                <dt className="col-span-2 min-w-0 text-sm font-medium sm:col-span-1">{t(feature)}</dt>
                <dd className="min-w-0 text-sm text-muted-foreground">
                  <span className="mb-0.5 block text-[11px] font-semibold text-muted-foreground/75 sm:hidden">{t('Free')}</span>
                  {renderComparisonValue(free)}
                </dd>
                <dd className="min-w-0 text-sm text-muted-foreground">
                  <span className="mb-0.5 block text-[11px] font-semibold text-muted-foreground/75 sm:hidden">{t('Plus')}</span>
                  {renderComparisonValue(plus)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t('Las descargas permanecen guardadas en el navegador o dispositivo donde se realizan; no se sincronizan a la nube.')}</p>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="subscription-plan-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="subscription-plan-title" className="text-base font-semibold">{t('Tu suscripción')}</h3>
            {account.email && <p className="mt-1 text-sm text-muted-foreground">{account.email}</p>}
          </div>
          {account.email && (
            <Button type="button" variant="ghost" size="sm" disabled={subscription.loading} onClick={() => void billing.refresh()}>
              {subscription.loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              {t('Actualizar estado')}
            </Button>
          )}
        </div>

        {subscription.loading && subscription.status === 'unknown' ? (
          <p className="mt-4 text-sm text-muted-foreground" role="status">{t('Consultando suscripción…')}</p>
        ) : subscription.active ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border/70 bg-background p-3">
            <div>
              <p className="font-medium">{t('Plan {plan}', { plan: t(activePlan?.label || 'Suscripción activa') })}</p>
              <p className="mt-1 text-sm text-muted-foreground">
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
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-border/70 bg-background p-3">
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
              {t('Mercado Pago autorizó la suscripción. Cytlex está esperando la confirmación del primer pago.')}
            </p>
            <Button type="button" variant="outline" size="sm" disabled={subscription.loading} onClick={() => setCancelOpen(true)}>
              {t('Cancelar suscripción')}
            </Button>
          </div>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted-foreground">{t('Sincronización remota y descargas de capítulos por lote.')}</p>
            {!account.email && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-border/70 bg-background p-3">
                <p className="text-sm text-muted-foreground">
                  {account.configured
                    ? t('Inicia sesión en Cuenta para suscribirte o administrar Cytlex Plus.')
                    : t('La suscripción estará disponible cuando se configure una cuenta de Cytlex.')}
                </p>
                {account.configured && (
                  <Button type="button" variant="outline" size="sm" onClick={() => navigate('/ajustes?section=cuenta')}>
                    {t('Ir a Cuenta')}
                  </Button>
                )}
              </div>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {PLANS.map((plan) => (
                <div key={plan.id} className="flex min-w-0 items-center justify-between gap-3 border border-border/70 bg-background p-3">
                  <div className="min-w-0">
                    <p className="font-medium">{t(plan.label)}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{formatCLP(plan.price)} {t(plan.period)}</p>
                  </div>
                  {account.email && (
                    <Button type="button" size="sm" disabled={!subscription.available || subscription.loading || !!busyPlan} onClick={() => void choosePlan(plan.id)}>
                      {busyPlan === plan.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                      {t('Suscribirme')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {account.email && !subscription.available && !subscription.loading && (
              <p className="mt-3 text-sm text-muted-foreground" role="status">
                {t('La facturación aún no está disponible en este entorno.')}
              </p>
            )}
          </>
        )}

        {subscription.error && <p className="mt-3 text-sm text-destructive" role="alert">{subscription.error}</p>}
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
