const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const admin = require("firebase-admin");

const decoded = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
  "utf8"
);
const serviceAccount = JSON.parse(decoded);

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Mongo Client Setup
const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

// Firebase Admin Setup
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// Middleware to verify Firebase token
const verifyFireBaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send({ message: "Unauthorized Access" });
  }

  const token = authHeader.split(" ")[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } catch (err) {
    return res.status(401).send({ message: "Unauthorized Access" });
  }
};

// Middleware to verify email token
const verifyEmailToken = (req, res, next) => {
  if (req.params.email !== req.decoded.email) {
    return res.status(401).send({ message: "Unauthorized Access" });
  }
  next();
};

// Main DB connection
async function run() {
  try {
    // Database
    const zeroSpoilDB = client.db("ZeroSpoilDB");
    // Foods Collections
    const foodsCollection = zeroSpoilDB.collection("foods");
    // Reviews Collections
    const reviewsCollection = zeroSpoilDB.collection("reviews");

    // Get all foods
    app.get("/foods-data", async (req, res) => {
      try {
        const result = await foodsCollection.find().toArray();
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Error fetching foods", error: err });
      }
    });

    // Get all reviews
    app.get("/reviews-data", async (req, res) => {
      try {
        const result = await reviewsCollection.find().toArray();
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Error fetching reviews", error: err });
      }
    });

    // Get foods expiring within 5 days
    app.get("/upcoming-expire-foods", async (req, res) => {
      try {
        const today = new Date();
        const sevenDaysLater = new Date();
        sevenDaysLater.setDate(today.getDate() + 6);

        const result = await foodsCollection
          .aggregate([
            { $addFields: { expiryDateObj: { $toDate: "$expiryDate" } } },
            {
              $match: { expiryDateObj: { $gte: today, $lte: sevenDaysLater } },
            },
          ])
          .toArray();

        res.send(result);
      } catch (err) {
        res.status(500).send({
          message: "Error fetching upcoming expiry foods",
          error: err,
        });
      }
    });

    // Get expired foods
    app.get("/expired-foods", async (req, res) => {
      try {
        const today = new Date();
        const result = await foodsCollection
          .aggregate([
            { $addFields: { expiryDateObj: { $toDate: "$expiryDate" } } },
            { $match: { expiryDateObj: { $lt: today } } },
            { $sort: { expiryDateObj: 1 } },
          ])
          .toArray();

        res.send(result);
      } catch (err) {
        res
          .status(500)
          .send({ message: "Error fetching expired foods", error: err });
      }
    });

    // Get food by ID
    app.get("/food-details/:id", async (req, res) => {
      try {
        const result = await foodsCollection.findOne({
          _id: new ObjectId(req.params.id),
        });
        if (!result)
          return res.status(404).send({ error: "Food item not found" });
        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Get food data by user email
    app.get(
      "/food-data-by-email/:email",
      verifyFireBaseToken,
      verifyEmailToken,
      async (req, res) => {
        try {
          const result = await foodsCollection
            .find({ userEmail: req.params.email })
            .toArray();
          res.send(result);
        } catch (error) {
          res.status(500).send({ error: "Internal server error" });
        }
      }
    );

    // Add new food
    app.post("/foods-data", verifyFireBaseToken, async (req, res) => {
      try {
        const food = req.body;
        if (!food || Object.keys(food).length === 0) {
          return res.status(400).send({ error: "Food data is required" });
        }
        food.userEmail = req.decoded.email;
        const result = await foodsCollection.insertOne(food);
        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Add note to food
    app.post("/food-data/:id", verifyFireBaseToken, async (req, res) => {
      try {
        const note = req.body.note;
        if (!note) return res.status(400).send({ error: "Note is required" });

        const foodItem = await foodsCollection.findOne({
          _id: new ObjectId(req.params.id),
        });
        if (!foodItem)
          return res.status(404).send({ error: "Food item not found" });

        if (foodItem.userEmail !== req.decoded.email) {
          return res.status(403).send({ error: "Unauthorized" });
        }

        const formatDate = (date) => {
          const pad = (n) => n.toString().padStart(2, "0");
          const year = date.getFullYear();
          const month = pad(date.getMonth() + 1);
          const day = pad(date.getDate());
          let hours = date.getHours();
          const minutes = pad(date.getMinutes());
          const ampm = hours >= 12 ? "pm" : "am";
          hours = pad(hours % 12 || 12);
          return `${year}-${month}-${day} ${hours}:${minutes} ${ampm}`;
        };

        const result = await foodsCollection.updateOne(
          { _id: new ObjectId(req.params.id) },
          { $set: { note, addedDate: formatDate(new Date()) } }
        );

        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Update food
    app.put("/foods-data/:id", async (req, res) => {
      try {
        const food = req.body;
        const result = await foodsCollection.updateOne(
          { _id: new ObjectId(req.params.id) },
          {
            $set: {
              title: food.title,
              quantity: food.quantity,
              expiryDate: food.expiryDate,
            },
          },
          { upsert: true }
        );
        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Delete food
    app.delete("/foods-data/:id", verifyFireBaseToken, async (req, res) => {
      try {
        const foodItem = await foodsCollection.findOne({
          _id: new ObjectId(req.params.id),
        });
        if (!foodItem)
          return res.status(404).send({ error: "Food item not found" });

        if (foodItem.userEmail !== req.decoded.email) {
          return res.status(403).send({ error: "Unauthorized" });
        }

        const result = await foodsCollection.deleteOne({
          _id: new ObjectId(req.params.id),
        });
        res.send({ message: "Food item deleted successfully" });
      } catch (error) {
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Search + Pagination
    app.get("/foods-data/search", async (req, res) => {
      try {
        const { search = "", category = "", page = 1, limit = 8 } = req.query;

        const query = {};
        if (search) query.title = { $regex: search, $options: "i" };
        if (category) query.category = category;

        // Convert to numbers
        const pageNumber = parseInt(page, 10) || 1;
        const limitNumber = parseInt(limit, 10) || 8;

        // Count total matching docs
        const totalItems = await foodsCollection.countDocuments(query);
        const totalPages = Math.ceil(totalItems / limitNumber);

        // Fetch paginated results
        const result = await foodsCollection
          .find(query)
          .skip((pageNumber - 1) * limitNumber)
          .limit(limitNumber)
          .toArray();

        res.send({
          foods: result,
          currentPage: pageNumber,
          totalPages,
          totalItems,
        });
      } catch (err) {
        res.status(500).send({
          message: "Error fetching filtered foods",
          error: err.message,
        });
      }
    });
  } finally {
  }
}
run().catch(console.dir);

// Root route
app.get("/", (req, res) => {
  res.send("Food Expire Tracker Server is getting track of your food!");
});

app.listen(port, () => {
  console.log(`ZeroSpoil Server is running on port: ${port}`);
});
