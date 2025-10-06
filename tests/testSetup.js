process.env.NODE_ENV = 'test';
process.env.MIN_INTERVIEW_RESPONSE_WORDS = '15'; // lower for faster unit validation
process.env.GEMINI_API_KEY = ''; // force offline fallback

// Setup in-memory Mongo to avoid hitting real cluster
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongoServer;
beforeAll(async () => {
	mongoServer = await MongoMemoryServer.create();
	process.env.MONGO_URI = mongoServer.getUri();
	await mongoose.connect(process.env.MONGO_URI);
});

afterAll(async () => {
	if (mongoose.connection.readyState) {
		await mongoose.disconnect();
	}
	if (mongoServer) await mongoServer.stop();
});
