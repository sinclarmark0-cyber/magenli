/**
 * End-to-End Pipeline Test Script
 * 
 * This script helps verify the text analysis pipeline is working correctly.
 * It checks:
 * 1. Database connectivity
 * 2. pg-boss queue connectivity
 * 3. OpenAI API connectivity
 * 4. Recent message processing status
 */

import { PrismaClient } from '@prisma/client';
import { PgBoss } from 'pg-boss';
import OpenAI from 'openai';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../../.env') });

const prisma = new PrismaClient();

async function testDatabase() {
  console.log('\n📊 Testing Database Connection...');
  try {
    await prisma.$connect();
    const messageCount = await prisma.message.count();
    const analyzedCount = await prisma.message.count({
      where: { isAnalyzed: true },
    });
    const detectionCount = await prisma.detection.count();
    
    console.log('✅ Database connection successful');
    console.log(`   Total messages: ${messageCount}`);
    console.log(`   Analyzed messages: ${analyzedCount}`);
    console.log(`   Detections: ${detectionCount}`);
    
    // Get recent messages
    const recentMessages = await prisma.message.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        content: true,
        type: true,
        isAnalyzed: true,
        createdAt: true,
      },
    });
    
    if (recentMessages.length > 0) {
      console.log('\n   Recent messages:');
      recentMessages.forEach((msg) => {
        console.log(`   - [${msg.type}] ${msg.content?.substring(0, 50) || '[no content]'} (Analyzed: ${msg.isAnalyzed})`);
      });
    }
    
    return true;
  } catch (error: any) {
    console.error('❌ Database connection failed:', error.message);
    return false;
  }
}

async function testPgBoss() {
  console.log('\n📬 Testing pg-boss Queue Connection...');
  try {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      console.warn('⚠️  DATABASE_URL not configured');
      return false;
    }

    const boss = new PgBoss({
      connectionString: databaseUrl,
      schema: 'pgboss',
    });

    boss.on('error', (err) => console.error('pg-boss error:', err));
    boss.on('warning', (warn) => console.warn('pg-boss warning:', warn));

    await boss.start();

    const installed = await boss.isInstalled();
    console.log('✅ pg-boss connection successful');
    console.log(`   Installed: ${installed ? 'yes' : 'no (schema/tables not created yet)'}`);

    // Best-effort queue stats (queue may not exist yet, which is fine)
    try {
      const stats = await boss.getQueueStats('text-analysis');
      console.log(`   text-analysis queue stats:`, stats);
    } catch (e: any) {
      console.log(`   text-analysis queue stats: (not available yet) ${e?.message ?? e}`);
    } finally {
      await boss.stop({ graceful: true, timeout: 5000 });
    }
    
    return true;
  } catch (error: any) {
    console.error('❌ pg-boss connection failed:', error.message);
    return false;
  }
}

async function testOpenAI() {
  console.log('\n🤖 Testing OpenRouter API Connection...');
  try {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      console.warn('⚠️  OPENROUTER_API_KEY not configured');
      return false;
    }

    const openai = new OpenAI({ 
      apiKey,
      baseURL: 'https://openrouter.ai/api/v1',
    });

    // Test with a simple completion
    const completion = await openai.chat.completions.create({
      // Direct-OpenRouter call — needs a full model id (the magenli-text-primary backend)
      model: process.env.OPENROUTER_TEXT_MODEL_PRIMARY ?? 'google/gemini-2.5-flash-lite',
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Say "test" if you can read this.' },
      ],
      max_tokens: 10,
    });

    const response = completion.choices[0]?.message?.content;
    console.log('✅ OpenRouter API connection successful');
    console.log(`   Test response: ${response}`);
    
    return true;
  } catch (error: any) {
    console.error('❌ OpenRouter API connection failed:', error.message);
    if (error.status) {
      console.error(`   Status: ${error.status}`);
    }
    return false;
  }
}

async function checkPipelineHealth() {
  console.log('\n🏥 Checking Pipeline Health...');
  
  try {
    // Check for messages stuck in processing
    const recentUnanalyzed = await prisma.message.findMany({
      where: {
        isAnalyzed: false,
        type: {
          in: ['TEXT', 'IMAGE'],
        },
        createdAt: {
          gte: new Date(Date.now() - 24 * 60 * 60 * 1000), // Last 24 hours
        },
      },
      take: 10,
    });

    if (recentUnanalyzed.length > 0) {
      console.warn(`⚠️  Found ${recentUnanalyzed.length} unanalyzed messages from last 24h`);
      console.log('   These messages may be stuck or waiting for processing');
    } else {
      console.log('✅ No stuck messages found');
    }

    // Check for recent detections
    const recentDetections = await prisma.detection.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        Message: {
          select: {
            content: true,
            senderName: true,
          },
        },
      },
    });

    if (recentDetections.length > 0) {
      console.log(`\n   Recent detections (${recentDetections.length}):`);
      recentDetections.forEach((det) => {
        console.log(`   - [${det.category}] Confidence: ${det.confidence}%`);
        console.log(`     Message: ${det.Message.content?.substring(0, 50) || '[no content]'}`);
      });
    }

    return true;
  } catch (error: any) {
    console.error('❌ Pipeline health check failed:', error.message);
    return false;
  }
}

async function main() {
  console.log('🧪 Text Analysis Pipeline - End-to-End Test\n');
  console.log('=' .repeat(50));

  const results = {
    database: await testDatabase(),
    pgboss: await testPgBoss(),
    openai: await testOpenAI(),
    health: await checkPipelineHealth(),
  };

  console.log('\n' + '='.repeat(50));
  console.log('\n📋 Test Results Summary:');
  console.log(`   Database: ${results.database ? '✅' : '❌'}`);
  console.log(`   pg-boss Queue: ${results.pgboss ? '✅' : '❌'}`);
  console.log(`   OpenRouter API: ${results.openai ? '✅' : '❌'}`);
  console.log(`   Pipeline Health: ${results.health ? '✅' : '❌'}`);

  const allPassed = Object.values(results).every((r) => r === true);
  
  if (allPassed) {
    console.log('\n✅ All tests passed! Pipeline is ready for end-to-end testing.');
  } else {
    console.log('\n⚠️  Some tests failed. Please fix the issues before proceeding.');
  }

  await prisma.$disconnect();
  process.exit(allPassed ? 0 : 1);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

