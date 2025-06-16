const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { MongoClient, ServerApiVersion } = require('mongodb');
const app = express();
const port = process.env.PORT || 3000;


// Middleware
app.use(cors());
app.use(express.json());



// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    // Get The Food Data All
    app.get('/foods-data', async (req, res) => {
      try {
        const result = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .find()
          .toArray();
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: 'Error fetching expired foods', error: err });
      }
    })

    // Get The Food Data Which Will Expire Within 5 Days
    app.get('/foods-data', async (req, res) => {
      try {
        const today = new Date();
        const fiveDaysLater = new Date();
        fiveDaysLater.setDate(today.getDate() + 5);

        const result = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .aggregate([
            {
              $addFields: {
                expiryDateObj: {
                  $toDate: "$expiryDate"
                }
              }
            },
            {
              $match: {
                expiryDateObj: {
                  $gte: today,
                  $lte: fiveDaysLater
                }
              }
            }
          ])
          .toArray();

        res.send(result);

      } catch (err) {
        res.status(500).send({ message: 'Error fetching expired foods', error: err });
      }
    })

    // Get The Food That Already Expired
    app.get('/expired-foods', async (req, res) => {
      try {
        const today = new Date();

        const result = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .aggregate([
            {
              $addFields: {
                expiryDateObj: { $toDate: "$expiryDate" }
              }
            },
            {
              $match: {
                expiryDateObj: { $lt: today }
              }
            },
            {
              $sort: {
                expiryDateObj: 1
              }
            }
          ])
          .toArray();

        res.send(result);
      } catch (err) {
        res.status(500).send({ message: 'Error fetching expired foods', error: err });
      }
    });

    // Post The Food Data
    app.post('/foods-data', async (req, res) => {
      const food = req.body;
      const result = await client.db('ZeroSpoil').collection('foods-data').insertOne(food);
      res.send(result);
    });



    // Send a ping to confirm a successful connection  
    await client.db("admin").command({ ping: 1 });
    console.log("Ping Pong . You successfully connected to MongoDB!");

  } finally {

  }
}
run().catch(console.dir);


app.get('/', (req, res) => {
  res.send('Food Expire Tracker Server is getting track of your food!');
})

app.listen(port, () => {
  console.log(`ZeroSpoil Server is running on port: ${port}`);
})
