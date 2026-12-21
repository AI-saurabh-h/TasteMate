# Vegetarian voice demo

This local prototype exercises guest chat and the Phase 15–16 voice experience. The production admission, accuracy, cost and interruption gates remain open. Browser speech recognition may process audio remotely. The app receives the transcript through the same guest chat action as typed questions. The private admin preview is independent.

## Reproduce on an empty local installation

1. Start PostgreSQL and Redis, apply the API migrations and provision a restricted runtime login as in the identity setup. Build the API. Use a disposable database with no real restaurant.
2. Use the same random RECOMMENDATION_WORKLOAD_TOKEN and TEXT_CHAT_ENABLED=true for NestJS and FastAPI. Set GUEST_REDIS_URL and DATABASE_RUNTIME_URL for NestJS. For this synthetic outlet only, set MENU_LABELLING_REQUIRED=false on NestJS because the dishes have no verified nutrition or allergen declarations. Leave paid providers off.
3. Start the API on port 3001 and the AI service on 3002. Set VOICE_ENABLED=true for the web server on 3000. Keep the API and AI service private.
4. From the project root, use a temporary password file with owner-only permissions and a password of at least 12 characters. Export DATABASE_MIGRATION_URL for the first command.

```sh
node apps/api/scripts/create-outlet-admin.mjs demo "Tulsi Vegetarian · Demo" < "$PASSWORD_FILE"
node apps/api/scripts/vegetarian-demo.mjs < "$PASSWORD_FILE"
```

The seed expects revision zero and publishes through the local API. Each dish's private source field links to background reading. Prices, quantities, preparations and taste ratings are illustrative. Confirm recipes, portions, allergens, availability and any labelling requirements with the kitchen before real use.

## Try the conversation

Open the printed path on localhost in a browser supporting Web Speech, choose **Start chat**, then **Talk to TasteMate**. Allow microphone access. Try “What does Palak Paneer look like?”, “How spicy is it?”, “What about the portion?” and “Recommend something sweet”. Wait for listening to resume after each reply. Tap **Stop voice** to interrupt playback or listening. The guest limit is six questions per minute. Text remains available when voice fails.

For a phone scan, configure GUEST_MENU_ORIGIN with a reachable HTTPS web origin and generate the QR at /admin/menu-qr. Scan it, select English, हिन्दी or मराठी and open Menu chat. A localhost QR points back to the phone. Test real microphones, playback, denial of permission and background noise on target devices before rollout.

## OpenAI mode for a private trial

Set TEXT_PROVIDER_MODE=openai, TEXT_OPENAI_MODEL=gpt-4.1-mini and OPENAI_API_KEY on FastAPI only. Use a secret binding and restart the service after rotation. For paid audio, also set WAITER_SPEECH_MODE=openai, WAITER_TRANSCRIPTION_MODE=openai and VOICE_ENABLED=true on FastAPI. Share the server-only RECOMMENDATION_WORKLOAD_TOKEN with Next.js for audio and set AI_ORIGIN to the FastAPI origin. Do not expose either secret to browser code. Provider flags default off. Use an authenticated preview for the demo.

For Hindi or Marathi, select the language above the chat before speaking. Tap **हिंदी में बोलें** or **मराठीत बोला**. A supported browser records a single utterance up to 14 seconds. The web server checks the guest session and sends the clip to FastAPI for gpt-4o-transcribe with the selected language. English and browsers without compatible recording support use browser recognition. Try “मुझे कुछ कुरकुरा खाना है”, “अब कुछ मीठा चाहिए” and “क्या वड़ा पाव मीठा होता है?” or “मला काहीतरी कुरकुरीत खायचं आहे”, “गोड काय आहे?” and “वडापाव गोड असतो का?”

The waiter requests a structured plan with the question, limited menu profiles and bounded session preferences. The Responses request uses store=false. The app accepts only known menu IDs and typed preferences. NestJS checks the shortlisted dishes, stock and price before the reply is composed. The web server sends the approved answer to gpt-4o-mini-tts using the Coral voice only for voice turns. Browser speech synthesis covers audio errors. Browser speech recognition can transmit microphone input to the browser vendor. Audio and raw transcripts do not belong in application logs. The generated food illustrations, estimates and ratings are fictional.

## Optional offline preference classifier

For CPU testing without paid inference, install node-llama-cpp 3.12.0 using npm inside services/local-waiter. This optional process is independent of the pnpm apps. Pass the same RECOMMENDATION_WORKLOAD_TOKEN to its server and set TEXT_PROVIDER_MODE=local on FastAPI. Run node server.mjs with the path to Qwen/Qwen2.5-1.5B-Instruct-GGUF qwen2.5-1.5b-instruct-q4_k_m.gguf (SHA256 6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e). The loopback server on 3012 constrains output to one label. Review the model licence before distribution. The default rules mode does not require these assets.
