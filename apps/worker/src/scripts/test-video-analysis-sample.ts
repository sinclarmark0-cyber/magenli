/**
 * End-to-End Video Analysis Integration Test (Sample Video Version)
 *
 * This version downloads a small sample video instead of generating one.
 * No ffmpeg installation required for this version.
 *
 * Usage: pnpm ts-node src/scripts/test-video-analysis-sample.ts
 */

import { PrismaClient } from '@prisma/client';
import { SqliteQueueService } from '../database/sqlite-queue.service';
import { ConfigService } from '@nestjs/config';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as https from 'https';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../../.env') });

const prisma = new PrismaClient();
const configService = new ConfigService();
const queueService = new SqliteQueueService(configService);

// Configuration
const TEST_VIDEO_DIR = path.join(os.tmpdir(), 'video-analysis-test');
const TEST_VIDEO_PATH = path.join(TEST_VIDEO_DIR, 'test-video.mp4');

/**
 * Download a small sample video
 * Uses a public domain sample video from the web
 */
async function downloadSampleVideo(): Promise<string> {
  console.log('\n🎬 Downloading sample video...');

  // Create test directory
  if (!existsSync(TEST_VIDEO_DIR)) {
    mkdirSync(TEST_VIDEO_DIR, { recursive: true });
  }

  // Clean up any existing test video
  if (existsSync(TEST_VIDEO_PATH)) {
    unlinkSync(TEST_VIDEO_PATH);
  }

  try {
    // Use a small sample video (approx 1MB, 10 seconds)
    // This is a public domain sample video
    const sampleVideoUrl = 'https://www.w3schools.com/html/mov_bbb.mp4';

    console.log(`   Downloading from: ${sampleVideoUrl}`);

    const videoData = await new Promise<Buffer>((resolve, reject) => {
      https.get(sampleVideoUrl, (res) => {
        const data: Buffer[] = [];
        res.on('data', (chunk) => data.push(chunk));
        res.on('end', () => resolve(Buffer.concat(data)));
        res.on('error', reject);
      });
    });

    writeFileSync(TEST_VIDEO_PATH, videoData);

    const stats = require('fs').statSync(TEST_VIDEO_PATH);
    console.log(`✅ Sample video downloaded: ${TEST_VIDEO_PATH}`);
    console.log(`   Size: ${(stats.size / 1024 / 1024).toFixed(2)} MB`);

    return TEST_VIDEO_PATH;
  } catch (error: any) {
    console.error('❌ Failed to download sample video:', error.message);
    console.error('   Falling back to creating a minimal test video...');

    // Create a minimal test video using Node.js (no ffmpeg required)
    // This is a very basic MP4 that's just enough to test the pipeline
    const minimalVideo = Buffer.from([
      // Minimal MP4 header (this won't play but will test file handling)
      0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6D, 0x70,
      0x00, 0x00, 0x00, 0x14, 0x6D, 0x6F, 0x6F, 0x76, 0x00, 0x00, 0x00, 0x6C, 0x6D,
      0x76, 0x68, 0x64, 0x00, 0x00, 0x00, 0x00,
    ]);

    writeFileSync(TEST_VIDEO_PATH, minimalVideo);
    console.log(`⚠️  Created minimal test video (won't play, tests file handling)`);

    return TEST_VIDEO_PATH;
  }
}

/**
 * Create a test account and user in the database
 */
async function createTestAccount() {
  console.log('\n👤 Creating test account...');

  // Check if test user exists
  let user = await prisma.user.findFirst({
    where: { email: 'video-test@example.com' },
  });

  if (!user) {
    user = await prisma.user.create({
      data: {
        username: 'video-test-user',
        email: 'video-test@example.com',
        password: 'test-password',
      },
    });
    console.log(`   Created test user: ${user.id}`);
  } else {
    console.log(`   Using existing test user: ${user.id}`);
  }

  // Check if test WhatsApp account exists
  let account = await prisma.whatsAppAccount.findFirst({
    where: {
      userId: user.id,
      name: 'Test Video Account',
    },
  });

  if (!account) {
    account = await prisma.whatsAppAccount.create({
      data: {
        userId: user.id,
        name: 'Test Video Account',
        phoneNumber: '+1234567890',
      },
    });
    console.log(`   Created test account: ${account.id}`);
  } else {
    console.log(`   Using existing test account: ${account.id}`);
  }

  return account;
}

/**
 * Create a video message in the database
 */
async function createVideoMessage(accountId: string, userId: string, videoPath: string) {
  console.log('\n📹 Creating video message in database...');

  // Copy video to media storage directory
  const mediaStorageDir = configService.get<string>('MEDIA_STORAGE_DIR') || './media';
  const mediaFileName = `test-video-${Date.now()}.mp4`;
  const mediaFilePath = path.join(mediaStorageDir, mediaFileName);

  // Ensure media directory exists
  if (!existsSync(mediaStorageDir)) {
    mkdirSync(mediaStorageDir, { recursive: true });
  }

  // Copy video file
  const fs = require('fs');
  fs.copyFileSync(videoPath, mediaFilePath);

  // Create message record
  const message = await prisma.message.create({
    data: {
      accountId: accountId,
      userId: userId,
      whatsappMessageId: `test-video-${Date.now()}`,
      senderId: 'test-sender-video',
      chatId: 'test-chat-video',
      senderName: 'Video Test Sender',
      timestamp: new Date(),
      type: 'VIDEO',
      mediaUrl: `file://${mediaFilePath}`,
      hasMedia: true,
      isAnalyzed: false,
    },
  });

  console.log(`✅ Video message created: ${message.id}`);
  console.log(`   Media URL: ${message.mediaUrl}`);

  return message;
}

/**
 * Queue the video message for analysis
 */
async function queueVideoMessage(messageId: string) {
  console.log('\n📬 Queuing video message for analysis...');

  const jobData = {
    messageId: messageId,
    type: 'VIDEO',
    timestamp: new Date().toISOString(),
  };

  await queueService.send('video-analysis', jobData);
  console.log(`✅ Job queued for video-analysis`);
}

/**
 * Wait for message analysis to complete
 */
async function waitForAnalysis(messageId: string, timeoutMs: number = 120000): Promise<any> {
  console.log('\n⏳ Waiting for video analysis to complete...');
  console.log(`   Timeout: ${timeoutMs / 1000}s`);
  console.log('\n   💡 Start the worker with: pnpm dev');
  console.log('   (in a separate terminal)');

  const startTime = Date.now();
  const pollInterval = 2000; // 2 seconds

  while (Date.now() - startTime < timeoutMs) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        Detection: true,
      },
    });

    if (!message) {
      throw new Error('Message not found');
    }

    if (message.isAnalyzed) {
      console.log('✅ Analysis complete!');
      return message;
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    process.stdout.write(`\r   Elapsed: ${elapsed}s...`);
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }

  throw new Error(`Analysis timeout after ${timeoutMs / 1000}s`);
}

/**
 * Display analysis results
 */
async function displayResults(message: any) {
  console.log('\n\n📊 Analysis Results:');
  console.log('═'.repeat(60));

  console.log(`Message ID: ${message.id}`);
  console.log(`Type: ${message.type}`);
  console.log(`Analyzed: ${message.isAnalyzed ? 'Yes' : 'No'}`);
  console.log(`Media URL: ${message.mediaUrl}`);

  if (message.Detection && message.Detection.length > 0) {
    console.log(`\n🎯 Detections Found: ${message.Detection.length}`);
    message.Detection.forEach((detection: any, index: number) => {
      console.log(`\n   Detection #${index + 1}:`);
      console.log(`   Category: ${detection.category}`);
      console.log(`   Confidence: ${detection.confidence}%`);
      console.log(`   Reasoning: ${detection.reasoning?.substring(0, 100)}...`);
      console.log(`   Created: ${detection.createdAt}`);
    });
  } else {
    console.log('\n✅ No harmful content detected');
    console.log('   The video was analyzed and considered safe');
  }

  console.log('═'.repeat(60));
}

/**
 * Verify temp files were cleaned up
 */
async function verifyCleanup(messageId: string) {
  console.log('\n🧹 Verifying cleanup...');

  const tempVideoDir = path.join(process.cwd(), 'temp', 'video');
  const tempFramesDir = path.join(process.cwd(), 'temp', 'video-frames');

  const fs = require('fs');

  // Check if temp directories exist
  const videoDirExists = existsSync(tempVideoDir);
  const framesDirExists = existsSync(tempFramesDir);

  if (videoDirExists) {
    const videoFiles = fs.readdirSync(tempVideoDir);
    console.log(`   Temp video dir exists: ${videoFiles.length} files`);
  } else {
    console.log(`   Temp video dir: cleaned up ✅`);
  }

  if (framesDirExists) {
    const frameFiles = fs.readdirSync(tempFramesDir);
    console.log(`   Temp frames dir exists: ${frameFiles.length} files`);
  } else {
    console.log(`   Temp frames dir: cleaned up ✅`);
  }
}

/**
 * Main test execution
 */
async function main() {
  console.log('🧪 Video Analysis - End-to-End Integration Test\n');
  console.log('═'.repeat(60));

  let testVideoPath: string | null = null;
  let testAccountId: string | null = null;
  let testMessageId: string | null = null;

  try {
    // Step 1: Initialize queue service
    console.log('\n🔧 Initializing queue service...');
    await queueService.onModuleInit();
    console.log('✅ Queue service initialized');

    // Step 2: Download sample video
    testVideoPath = await downloadSampleVideo();

    // Step 3: Create test account and message
    const account = await createTestAccount();
    testAccountId = account.id;

    const message = await createVideoMessage(account.id, account.userId, testVideoPath);
    testMessageId = message.id;

    // Step 4: Queue for analysis
    await queueVideoMessage(message.id);

    // Step 5: Wait for analysis
    const analyzedMessage = await waitForAnalysis(message.id, 180000); // 3 minutes

    // Step 6: Display results
    await displayResults(analyzedMessage);

    // Step 7: Verify cleanup
    await verifyCleanup(message.id);

    // Success!
    console.log('\n✅ Integration test completed successfully!');
    console.log('\n💡 Note: The test video file is stored at:');
    console.log(`   ${testVideoPath}`);
    console.log('   You can delete it manually if needed.');

  } catch (error: any) {
    console.error('\n❌ Integration test failed:', error.message);
    console.error(error.stack);

    // Clean up test data on failure
    if (testMessageId) {
      try {
        console.log('\n🧹 Cleaning up test data...');
        await prisma.detection.deleteMany({ where: { messageId: testMessageId } });
        await prisma.message.delete({ where: { id: testMessageId } });
        console.log('   Test data cleaned up');
      } catch (e) {
        console.warn('   Failed to clean up test data:', (e as Error).message);
      }
    }

    process.exit(1);
  } finally {
    // Clean up test video
    if (testVideoPath && existsSync(testVideoPath)) {
      try {
        unlinkSync(testVideoPath);
        console.log('\n🧹 Test video file cleaned up');
      } catch (e) {
        console.warn('   Failed to clean up test video:', (e as Error).message);
      }
    }

    // Clean up test directory
    try {
      const fs = require('fs');
      const files = fs.readdirSync(TEST_VIDEO_DIR);
      if (files.length === 0) {
        fs.rmdirSync(TEST_VIDEO_DIR);
      }
    } catch (e) {
      // Ignore
    }

    await prisma.$disconnect();
    await queueService.onModuleDestroy();
  }
}

// Run the test
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
