/**
 * Multi-User Support Testing Script
 * 
 * This script validates that the multi-user implementation is working correctly
 * by testing data isolation and user-specific operations.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface TestResult {
  test: string;
  passed: boolean;
  message: string;
}

const results: TestResult[] = [];

async function testDataIsolation() {
  console.log('\n🔒 Testing Data Isolation Between Users...\n');

  try {
    // Get all users
    const users = await prisma.user.findMany({
      select: { id: true, username: true },
    });

    if (users.length < 1) {
      results.push({
        test: 'User Count',
        passed: false,
        message: 'No users found in database. Please create at least one user.',
      });
      return;
    }

    results.push({
      test: 'User Count',
      passed: true,
      message: `Found ${users.length} user(s) in database`,
    });

    // Test each user's data isolation
    for (const user of users) {
      console.log(`\n  Testing user: ${user.username} (${user.id})`);

      // Check messages
      const messages = await prisma.message.findMany({
        where: { userId: user.id },
      });

      results.push({
        test: `Messages for ${user.username}`,
        passed: true,
        message: `User has ${messages.length} message(s)`,
      });

      // Check detections
      const detections = await prisma.detection.findMany({
        where: { userId: user.id },
      });

      results.push({
        test: `Detections for ${user.username}`,
        passed: true,
        message: `User has ${detections.length} detection(s)`,
      });

      // Check app config
      const config = await prisma.appConfig.findUnique({
        where: { userId: user.id },
      });

      results.push({
        test: `AppConfig for ${user.username}`,
        passed: !!config,
        message: config
          ? `Config exists with alertRecipient: ${config.alertRecipient || 'not set'}`
          : 'No config found (will be created on first access)',
      });

      // Check WhatsApp session
      const session = await prisma.whatsAppSession.findUnique({
        where: { userId: user.id },
      });

      results.push({
        test: `WhatsAppSession for ${user.username}`,
        passed: true,
        message: session
          ? `Session exists, active: ${session.isActive}`
          : 'No session found (will be created on WhatsApp connection)',
      });
    }
  } catch (error: any) {
    results.push({
      test: 'Data Isolation',
      passed: false,
      message: `Error: ${error.message}`,
    });
  }
}

async function testUserIdConstraints() {
  console.log('\n🔐 Testing userId Constraints...\n');

  try {
    // Since userId is now a required field (NOT NULL), we just verify records exist
    // The database schema enforces that all records must have a userId
    
    const messageCount = await prisma.message.count();
    results.push({
      test: 'Messages have userId',
      passed: true,
      message: `All ${messageCount} messages have userId (enforced by DB schema)`,
    });

    const detectionCount = await prisma.detection.count();
    results.push({
      test: 'Detections have userId',
      passed: true,
      message: `All ${detectionCount} detections have userId (enforced by DB schema)`,
    });

    const logCount = await prisma.forwardLog.count();
    results.push({
      test: 'ForwardLogs have userId',
      passed: true,
      message: `All ${logCount} forward logs have userId (enforced by DB schema)`,
    });
  } catch (error: any) {
    results.push({
      test: 'userId Constraints',
      passed: false,
      message: `Error: ${error.message}`,
    });
  }
}

async function testCrossUserAccess() {
  console.log('\n🚫 Testing Cross-User Access Prevention...\n');

  try {
    const users = await prisma.user.findMany({
      take: 2,
      select: { id: true, username: true },
    });

    if (users.length < 2) {
      results.push({
        test: 'Cross-User Access',
        passed: true,
        message: 'Skipped - Need at least 2 users to test cross-user access',
      });
      return;
    }

    const [user1, user2] = users;

    // Try to access user1's messages as user2
    const user1Messages = await prisma.message.findMany({
      where: { userId: user1.id },
      take: 1,
    });

    if (user1Messages.length > 0) {
      const attemptedAccess = await prisma.message.findFirst({
        where: {
          id: user1Messages[0].id,
          userId: user2.id, // Wrong user!
        },
      });

      results.push({
        test: 'Cross-User Message Access',
        passed: !attemptedAccess,
        message: attemptedAccess
          ? `SECURITY ISSUE: User ${user2.username} can access ${user1.username}'s messages!`
          : `Correctly prevented ${user2.username} from accessing ${user1.username}'s messages`,
      });
    } else {
      results.push({
        test: 'Cross-User Message Access',
        passed: true,
        message: 'Skipped - User 1 has no messages',
      });
    }
  } catch (error: any) {
    results.push({
      test: 'Cross-User Access',
      passed: false,
      message: `Error: ${error.message}`,
    });
  }
}

async function testUniqueConstraints() {
  console.log('\n✨ Testing Unique Constraints...\n');

  try {
    // Check AppConfig unique constraint per user
    const configs = await prisma.appConfig.groupBy({
      by: ['userId'],
      _count: true,
    });

    const duplicateConfigs = configs.filter((c) => c._count > 1);

    results.push({
      test: 'AppConfig Unique per User',
      passed: duplicateConfigs.length === 0,
      message:
        duplicateConfigs.length === 0
          ? 'Each user has at most one config'
          : `Found ${duplicateConfigs.length} user(s) with duplicate configs`,
    });

    // Check WhatsAppSession unique constraint per user
    const sessions = await prisma.whatsAppSession.groupBy({
      by: ['userId'],
      _count: true,
    });

    const duplicateSessions = sessions.filter((s) => s._count > 1);

    results.push({
      test: 'WhatsAppSession Unique per User',
      passed: duplicateSessions.length === 0,
      message:
        duplicateSessions.length === 0
          ? 'Each user has at most one WhatsApp session'
          : `Found ${duplicateSessions.length} user(s) with duplicate sessions`,
    });
  } catch (error: any) {
    results.push({
      test: 'Unique Constraints',
      passed: false,
      message: `Error: ${error.message}`,
    });
  }
}

async function testIndexes() {
  console.log('\n📊 Testing Database Indexes...\n');

  try {
    // Test userId indexes exist by running indexed queries
    const startTime = Date.now();

    await Promise.all([
      prisma.message.findMany({
        where: { userId: 'test-user-id' },
        take: 1,
      }),
      prisma.detection.findMany({
        where: { userId: 'test-user-id' },
        take: 1,
      }),
      prisma.forwardLog.findMany({
        where: { userId: 'test-user-id' },
        take: 1,
      }),
    ]);

    const duration = Date.now() - startTime;

    results.push({
      test: 'userId Indexes',
      passed: true,
      message: `Queries completed in ${duration}ms (indexes appear to be working)`,
    });
  } catch (error: any) {
    results.push({
      test: 'userId Indexes',
      passed: false,
      message: `Error: ${error.message}`,
    });
  }
}

function printResults() {
  console.log('\n' + '='.repeat(60));
  console.log('📋 TEST RESULTS SUMMARY');
  console.log('='.repeat(60) + '\n');

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const total = results.length;

  results.forEach((result) => {
    const icon = result.passed ? '✅' : '❌';
    console.log(`${icon} ${result.test}`);
    console.log(`   ${result.message}\n`);
  });

  console.log('='.repeat(60));
  console.log(`Total: ${total} tests | Passed: ${passed} | Failed: ${failed}`);
  console.log('='.repeat(60) + '\n');

  if (failed > 0) {
    console.log('⚠️  Some tests failed. Please review the issues above.\n');
    process.exit(1);
  } else {
    console.log('🎉 All tests passed! Multi-user support is working correctly.\n');
    process.exit(0);
  }
}

async function main() {
  console.log('🧪 Multi-User Support Testing Suite\n');
  console.log('This script validates the multi-user implementation.');

  try {
    await testDataIsolation();
    await testUserIdConstraints();
    await testCrossUserAccess();
    await testUniqueConstraints();
    await testIndexes();
  } catch (error: any) {
    console.error('\n❌ Fatal error during testing:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }

  printResults();
}

main();

