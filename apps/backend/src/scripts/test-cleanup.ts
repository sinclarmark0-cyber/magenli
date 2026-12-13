import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { CleanupService } from '../modules/cleanup/cleanup.service';

async function testCleanup() {
  console.log('🧪 Testing Cleanup Service...\n');

  // Create NestJS application context
  const app = await NestFactory.createApplicationContext(AppModule);
  const cleanupService = app.get(CleanupService);

  try {
    // Test 1: Get cleanup statistics
    console.log('📊 Test 1: Getting cleanup statistics for messages older than 14 days...');
    const stats = await cleanupService.getCleanupStats(14);
    console.log(`   Found ${stats.count} messages older than ${stats.messagesOlderThan.toISOString()}\n`);

    // Test 2: Get statistics for different time periods
    console.log('📊 Test 2: Getting cleanup statistics for different time periods...');
    const stats7Days = await cleanupService.getCleanupStats(7);
    console.log(`   7 days: ${stats7Days.count} messages`);
    
    const stats30Days = await cleanupService.getCleanupStats(30);
    console.log(`   30 days: ${stats30Days.count} messages`);
    
    const stats90Days = await cleanupService.getCleanupStats(90);
    console.log(`   90 days: ${stats90Days.count} messages\n`);

    // Test 3: Prompt for manual cleanup
    console.log('🗑️  Test 3: Manual cleanup test');
    console.log('   To perform actual cleanup, uncomment the following line in the script:');
    console.log('   // const result = await cleanupService.manualCleanup(14);');
    console.log('   This is commented out to prevent accidental data deletion during testing.\n');

    // Uncomment the following lines to actually perform cleanup:
    // console.log('   Performing manual cleanup of messages older than 14 days...');
    // const result = await cleanupService.manualCleanup(14);
    // console.log(`   ✅ Successfully deleted ${result.deletedCount} messages\n`);

    console.log('✅ All tests completed successfully!');
    console.log('\n📝 Notes:');
    console.log('   - The automated cron job runs daily at 2:00 AM UTC');
    console.log('   - Messages older than 14 days will be automatically deleted');
    console.log('   - Related Detection and VideoForward records are cascade deleted');
    console.log('   - Use the manual cleanup API endpoint to trigger cleanup on demand');

  } catch (error) {
    console.error('❌ Test failed:', error);
    throw error;
  } finally {
    await app.close();
  }
}

// Run the test
testCleanup()
  .then(() => {
    console.log('\n✨ Test script completed');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Test script failed:', error);
    process.exit(1);
  });

