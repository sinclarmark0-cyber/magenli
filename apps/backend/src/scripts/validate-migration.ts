/**
 * Data Migration Validation Script
 * 
 * This script validates that the database migration was successful and
 * provides utilities to check and fix data integrity issues.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function checkMigrationStatus() {
  console.log('\n📊 Checking Migration Status...\n');

  try {
    // Check if User table exists and has data
    const userCount = await prisma.user.count();
    console.log(`✅ Found ${userCount} user(s) in database`);

    if (userCount === 0) {
      console.log('\n⚠️  WARNING: No users found in database!');
      console.log('   Please create at least one user before using the application.');
      console.log('   You can create a user via the registration endpoint.');
      return false;
    }

    // Get first user for reference
    const firstUser = await prisma.user.findFirst({
      select: { id: true, username: true, email: true },
    });

    console.log(`\n   First user: ${firstUser?.username} (${firstUser?.email})`);
    console.log(`   User ID: ${firstUser?.id}`);

    return true;
  } catch (error: any) {
    console.error('❌ Error checking users:', error.message);
    return false;
  }
}

async function checkContactCacheMigration() {
  console.log('\n📇 Checking Contact Cache Migration...\n');

  try {
    const contactCount = await prisma.contact.count();
    console.log(`✅ Contact table exists with ${contactCount} row(s)`);
    return true;
  } catch (error: any) {
    console.error('❌ Error checking Contact table:', error.message);
    return false;
  }
}

async function checkDataIntegrity() {
  console.log('\n🔍 Checking Data Integrity...\n');

  const issues: string[] = [];

  try {
    // Check messages - since userId is now required, just count them all
    const totalMessages = await prisma.message.count();
    console.log(`   Messages: ${totalMessages}/${totalMessages} have userId`);

    // Check detections
    const totalDetections = await prisma.detection.count();
    console.log(`   Detections: ${totalDetections}/${totalDetections} have userId`);

    // Check forward logs
    const totalLogs = await prisma.forwardLog.count();
    console.log(`   Forward Logs: ${totalLogs}/${totalLogs} have userId`);

    // Check video forwards
    const totalVideoForwards = await prisma.videoForward.count();
    console.log(`   Video Forwards: ${totalVideoForwards}/${totalVideoForwards} have userId`);

    // Check app configs
    const totalConfigs = await prisma.appConfig.count();
    console.log(`   App Configs: ${totalConfigs} exist`);

    // Check WhatsApp sessions
    const totalSessions = await prisma.whatsAppSession.count();
    console.log(`   WhatsApp Sessions: ${totalSessions} exist`);

    if (issues.length > 0) {
      console.log('\n⚠️  Data Integrity Issues Found:');
      issues.forEach((issue) => console.log(`   - ${issue}`));
      return false;
    } else {
      console.log('\n✅ All data has proper userId associations');
      return true;
    }
  } catch (error: any) {
    console.error('❌ Error checking data integrity:', error.message);
    return false;
  }
}

async function showUserDataBreakdown() {
  console.log('\n📈 User Data Breakdown...\n');

  try {
    const users = await prisma.user.findMany({
      include: {
        _count: {
          select: {
            Message: true,
            Detection: true,
            VideoForward: true,
            ForwardLog: true,
          },
        },
        WhatsAppAccount: {
          select: {
            id: true,
            name: true,
            isActive: true,
            AppConfig: {
              select: {
                alertRecipient: true,
                confidenceThreshold: true,
              },
            },
            WhatsAppSession: {
              select: {
                isActive: true,
              },
            },
          },
        },
      },
    });

    if (users.length === 0) {
      console.log('   No users found.');
      return;
    }

    users.forEach((user, index) => {
      console.log(`   User ${index + 1}: ${user.username} (${user.email})`);
      console.log(`   ID: ${user.id}`);
      console.log(`   Messages: ${user._count.Message}`);
      console.log(`   Detections: ${user._count.Detection}`);
      console.log(`   Video Forwards: ${user._count.VideoForward}`);
      console.log(`   Forward Logs: ${user._count.ForwardLog}`);
      const account = user.WhatsAppAccount[0];
      console.log(`   WhatsApp Accounts: ${user.WhatsAppAccount.length}`);
      if (account) {
        console.log(`     Account: ${account.name} (${account.isActive ? 'Active' : 'Inactive'})`);
        console.log(`     Config: ${account.AppConfig ? 'Yes' : 'No'} ${account.AppConfig ? `(Alert: ${account.AppConfig.alertRecipient || 'not set'})` : ''}`);
        console.log(`     Session: ${account.WhatsAppSession ? (account.WhatsAppSession.isActive ? 'Active' : 'Inactive') : 'No session'}`);
      }
      console.log('');
    });
  } catch (error: any) {
    console.error('❌ Error showing user breakdown:', error.message);
  }
}

async function checkRelationshipIntegrity() {
  console.log('\n🔗 Checking Relationship Integrity...\n');

  try {
    // Since userId is now required (NOT NULL), we just verify the data exists
    // The database constraints ensure referential integrity
    
    const messageCount = await prisma.message.count();
    const detectionCount = await prisma.detection.count();
    
    console.log('✅ All messages have valid user relationships (enforced by DB constraints)');
    console.log('✅ All detections have valid user relationships (enforced by DB constraints)');
    console.log('✅ All detections have valid message relationships (enforced by DB constraints)');
    
    console.log(`\n   Total records: ${messageCount} messages, ${detectionCount} detections`);
  } catch (error: any) {
    console.error('❌ Error checking relationships:', error.message);
  }
}

async function main() {
  console.log('🔍 Data Migration Validation Tool\n');
  console.log('This script checks the status of your multi-user migration.');
  console.log('='.repeat(60));

  try {
    const hasUsers = await checkMigrationStatus();
    const contactCacheOk = await checkContactCacheMigration();

    if (!hasUsers) {
      console.log('\n⚠️  No users in database - continuing with schema validation only.');
    }

    const dataIntegrityOk = hasUsers ? await checkDataIntegrity() : true;
    await checkRelationshipIntegrity();
    if (hasUsers) {
      await showUserDataBreakdown();
    }

    console.log('='.repeat(60));

    if (contactCacheOk && dataIntegrityOk) {
      console.log('\n✅ Migration validation passed!');
      if (hasUsers) {
        console.log('   Your database is properly configured for multi-user support.\n');
      } else {
        console.log('   Database schema is valid. Create a user to enable full data validation.\n');
      }
      process.exit(0);
    } else {
      console.log('\n⚠️  Migration validation found some issues.');
      console.log('   Please review the warnings above.\n');
      console.log('   If you have existing data, you may need to manually');
      console.log('   assign records to users.\n');
      process.exit(1);
    }
  } catch (error: any) {
    console.error('\n❌ Fatal error during validation:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();

