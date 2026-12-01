// Retired outgoing transport. Campaigns are supplied only through the authenticated pull APIs.
// Keep these exports as an explicit compatibility error for old operational scripts.
const webhookConfig = () => null
const notifyCampaign = async () => { throw Object.assign(new Error('Campanhas são consultadas pelo parceiro nas APIs da Realmed.'), {status:410,code:'CAMPAIGN_API_PULL_ONLY'}) }
const runDueCampaigns = async () => ({deliveryMode:'API_PULL',attempted:0})
const startWorker = () => null
module.exports = {webhookConfig,notifyCampaign,runDueCampaigns,startWorker}
