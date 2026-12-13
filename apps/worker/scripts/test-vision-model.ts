/**
 * Integration test script to verify vision model works with OpenRouter.
 *
 * Usage:
 *   cd apps/worker
 *   OPENROUTER_API_KEY=sk-or-v1-... npx ts-node scripts/test-vision-model.ts
 *
 * Or with dotenv:
 *   npx ts-node -r dotenv/config scripts/test-vision-model.ts
 */
import OpenAI from 'openai';

// Direct-OpenRouter script — needs a full model id (the magenli-vision backend).
const MODEL = process.env.OPENROUTER_VISION_MODEL || 'google/gemini-2.5-flash-lite';
const API_KEY = process.env.OPENROUTER_API_KEY;

async function testVisionModel() {
  if (!API_KEY) {
    console.error('ERROR: OPENROUTER_API_KEY environment variable not set');
    console.error('Usage: OPENROUTER_API_KEY=sk-or-v1-... npx ts-node scripts/test-vision-model.ts');
    process.exit(1);
  }

  console.log(`Testing vision model: ${MODEL}`);
  console.log('API Key:', `${API_KEY.substring(0, 12)}...${API_KEY.substring(API_KEY.length - 4)}`);

  const client = new OpenAI({
    apiKey: API_KEY,
    baseURL: 'https://openrouter.ai/api/v1',
  });

  // Create a simple test image (1x1 red pixel PNG)
  // This is a valid PNG encoded in base64
  const testImageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

  console.log('\nSending request to OpenRouter...');
  const startTime = Date.now();

  try {
    const completion = await client.chat.completions.create({
      model: MODEL,
      messages: [
        {
          role: 'system',
          content: 'Describe what you see in the image. Respond with JSON: { "description": "..." }',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is in this image?' },
            {
              type: 'image_url',
              image_url: {
                url: `data:image/png;base64,${testImageBase64}`,
                detail: 'low',
              },
            },
          ],
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 100,
    });

    const elapsed = Date.now() - startTime;
    const response = completion.choices[0]?.message?.content;

    console.log('\n=== SUCCESS ===');
    console.log(`Time: ${elapsed}ms`);
    console.log('Model used:', completion.model);
    console.log('Response:', response);
    console.log('\nUsage:');
    console.log('  - Prompt tokens:', completion.usage?.prompt_tokens);
    console.log('  - Completion tokens:', completion.usage?.completion_tokens);
    console.log('  - Total tokens:', completion.usage?.total_tokens);
    console.log('\nVision model verification PASSED');
    process.exit(0);
  } catch (error: any) {
    const elapsed = Date.now() - startTime;
    console.error('\n=== FAILED ===');
    console.error(`Time: ${elapsed}ms`);
    console.error('Error:', error.message);

    if (error.response?.data) {
      console.error('Response details:', JSON.stringify(error.response.data, null, 2));
    }

    if (error.status) {
      console.error('HTTP Status:', error.status);
    }

    console.error('\nVision model verification FAILED');
    process.exit(1);
  }
}

testVisionModel();
