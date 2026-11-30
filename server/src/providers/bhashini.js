/**
 * BHASHINI translation provider (P1).
 * Primary translator: Tamil→English and English→Tamil.
 * Keyless mode skips translation; falls back to Gemini if BHASHINI keys are missing.
 */

/**
 * Translate text using BHASHINI.
 * Step 1: Config call to get service ID and inference key.
 * Step 2: Inference call with the returned credentials.
 *
 * @param {object} params
 * @param {string} params.text - Text to translate
 * @param {string} params.sourceLang - Source language code (e.g., 'ta')
 * @param {string} params.targetLang - Target language code (e.g., 'en')
 * @param {string} params.userId - BHASHINI_USER_ID
 * @param {string} params.ulcaApiKey - BHASHINI_ULCA_API_KEY
 * @returns {Promise<string>} Translated text
 */
export async function translateWithBhashini({ text, sourceLang, targetLang, userId, ulcaApiKey }) {
  if (!userId || !ulcaApiKey) {
    throw new Error('BHASHINI credentials not set');
  }

  // Step 1: Get pipeline config
  const configResponse = await fetch('https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'userID': userId,
      'ulcaApiKey': ulcaApiKey,
    },
    body: JSON.stringify({
      pipelineTasks: [{
        taskType: 'translation',
        config: {
          language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
        },
      }],
      pipelineRequestConfig: {
        pipelineId: '64392f96daac500b55c543cd',
      },
    }),
  });

  if (!configResponse.ok) {
    const errorText = await configResponse.text().catch(() => '');
    throw new Error(`BHASHINI config error: ${configResponse.status} ${errorText}`);
  }

  const configData = await configResponse.json();
  const pipelineConfig = configData.pipelineResponseConfig?.[0];
  const inferenceKey = configData.pipelineInferenceAPIEndPoint?.inferenceApiKey?.value;
  const inferenceUrl = configData.pipelineInferenceAPIEndPoint?.callbackUrl;
  const serviceId = pipelineConfig?.config?.[0]?.serviceId;

  if (!inferenceKey || !inferenceUrl || !serviceId) {
    throw new Error('BHASHINI config response missing required fields');
  }

  // Step 2: Call inference endpoint
  const inferenceResponse = await fetch(inferenceUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': inferenceKey,
    },
    body: JSON.stringify({
      pipelineTasks: [{
        taskType: 'translation',
        config: {
          language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
          serviceId,
        },
      }],
      inputData: {
        input: [{ source: text }],
      },
    }),
  });

  if (!inferenceResponse.ok) {
    const errorText = await inferenceResponse.text().catch(() => '');
    throw new Error(`BHASHINI inference error: ${inferenceResponse.status} ${errorText}`);
  }

  const inferenceData = await inferenceResponse.json();
  const translated = inferenceData.pipelineResponse?.[0]?.output?.[0]?.target;

  if (!translated) {
    throw new Error('BHASHINI returned no translation');
  }

  return translated;
}
