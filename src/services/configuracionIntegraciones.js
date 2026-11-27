import { guardarVariablesEntorno } from './variablesEntorno.js';
import { INDIGO_CONFIG } from '../env/env.js';
import { reiniciarEstadoNewRelic } from '../monitoreo/newrelic.js';


export const obtenerIntegraciones = () => ({
    sendgridConfigurado: Boolean(INDIGO_CONFIG.sendgridApiKey),
    newrelicConfigurado: Boolean(INDIGO_CONFIG.newRelic.apiKey),
    keyId: INDIGO_CONFIG.newRelic.keyId ?? '',
    account: INDIGO_CONFIG.newRelic.account ?? '',
    region: INDIGO_CONFIG.newRelic.region,
    enabled: INDIGO_CONFIG.newRelic.enabled,
});

export const guardarIntegraciones = (datos) => {
    const valores = {
        KEY_ID: datos.keyId, ACCOUNT: datos.account,
        NEW_RELIC_REGION: datos.region, NEW_RELIC_ENABLED: String(datos.enabled),
    };
    if (datos.sendgridApiKey) valores.SENDGRID_API_KEY = datos.sendgridApiKey;
    if (datos.newrelicApiKey) valores.APIKEY_NEW_RELIC = datos.newrelicApiKey;
    return guardarVariablesEntorno(valores, () => {
    if (datos.sendgridApiKey) INDIGO_CONFIG.sendgridApiKey = datos.sendgridApiKey;
    if (datos.newrelicApiKey) INDIGO_CONFIG.newRelic.apiKey = datos.newrelicApiKey;
    Object.assign(INDIGO_CONFIG.newRelic, { keyId: datos.keyId, account: datos.account, region: datos.region, enabled: datos.enabled });
    reiniciarEstadoNewRelic();
        return obtenerIntegraciones();
    });
};
