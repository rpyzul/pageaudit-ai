import { NextResponse } from 'next/server';
import { getAccurateModelName, getFastModelName } from '@/lib/ai-pricing';
import { getGeminiKeyMode, isGeminiConfigured } from '@/lib/gemini-pipeline';

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
      keyMode: getGeminiKeyMode(),
      fastModel: getFastModelName(),
      accurateModel: getAccurateModelName(),
      storage: 'local-json',
    },
    { status: 200 },
  );
}
