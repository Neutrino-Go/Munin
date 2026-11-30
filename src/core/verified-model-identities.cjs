'use strict';

const { hash } = require('./domain.cjs');
const { verified } = require('./text-request-options.cjs');
const { verifiedModelConnections } = require('./seedream-covers.cjs');

function identityLabel(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return /^[a-z][\w+.-]*:\/\//i.test(text) || /[\u0000-\u001f\u007f]/u.test(text) ? '' : text.slice(0, 160);
}

function project(service, state) {
  const identities = new Map();
  const add = (channel, provider, configuredModel, reportedModel, name) => {
    const model = identityLabel(configuredModel);
    if (!model) return;
    const label = identityLabel(reportedModel);
    const id = 'model:verified-' + hash({ provider, model }).slice(0, 24);
    const identity = identities.get(id);
    if (identity) {
      if (!identity.channels.includes(channel)) identity.channels.push(channel);
      return;
    }
    identities.set(id, { id, channel, channels:[channel], provider: identityLabel(provider), model,
      reportedModel: label, name: identityLabel(name) || label || model });
  };
  for (const connection of (state.connections || []).filter(verified)) {
    add('text', connection.provider, connection.model, connection.lastResponseModel, connection.modelDisplayName);
  }
  for (const connection of verifiedModelConnections(service, state.system, state.imageConnection)) {
    add('image', connection.providerLabel, connection.model, connection.model, connection.label);
  }
  return [...identities.values()];
}

module.exports = { project };
