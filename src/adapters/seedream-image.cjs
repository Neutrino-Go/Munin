'use strict';

const { requestImage } = require('./image-generation.cjs');

const ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3/images/generations';
const MODEL = 'doubao-seedream-5-0-flash-260915';

function generate({ secret, prompt, kind = 'cover', fetchImpl }) {
  const icon = kind === 'icon';
  return requestImage({
    endpoint: ENDPOINT,
    provider: '火山方舟',
    body: {
      model: MODEL,
      prompt,
      size: icon ? '1024x1024' : '2000x800',
      output_format: icon ? 'png' : 'jpeg',
      response_format: 'b64_json',
      watermark: false
    },
    secret,
    fetchImpl
  });
}

module.exports = { ENDPOINT, MODEL, generate };
