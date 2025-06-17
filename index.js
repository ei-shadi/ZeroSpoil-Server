const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

const admin = require("firebase-admin");
const decoded = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
const serviceAccount = JSON.parse(decoded);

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


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


const verifyFireBaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;


  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).send({ message: 'Unauthorized Access' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  }
  catch (err) {
    return res.status(401).send({ message: 'Unauthorized Access' });
  }
}

const verifyEmailToken = (req, res, next) => {
  if (req.params.email !== req.decoded.email) {
    return res.status(401).send({ message: 'Unauthorized Access' });
  }
  next();
}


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
    app.get('/upcoming-expire-foods', async (req, res) => {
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

    // Get The Food Data With Specific Id
    app.get('/food-details/:id', async (req, res) => {
      try {
        const id = req.params.id;
        const query = { _id: new ObjectId(id) };
        const result = await client.db('ZeroSpoil').collection('foods-data').findOne(query);

        if (!result) {
          return res.status(404).send({ error: 'Food item not found' });
        }

        res.send(result);
      } catch (error) {
        console.error('Error fetching food details:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Get The Food Data By Email
    app.get('/food-data-by-email/:email', verifyFireBaseToken, verifyEmailToken, async (req, res) => {
      try {
        const email = req.params.email;
        const query = { userEmail: email };
        const result = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .find(query)
          .toArray();

        res.send(result);
      } catch (error) {
        console.error('Error fetching food data by email:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Post The Food Data
    app.post('/foods-data', verifyFireBaseToken, async (req, res) => {
      try {
        const food = req.body;

        if (!food || Object.keys(food).length === 0) {
          return res.status(400).send({ error: 'Food data is required' });
        }
        // Attach authenticated user's email to the food item
        food.userEmail = req.decoded.email;

        const result = await client.db('ZeroSpoil').collection('foods-data').insertOne(food);
        res.send(result);
      } catch (error) {
        console.error('Error inserting food data:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Post The Note For Food
    app.post('/food-data/:id', verifyFireBaseToken, async (req, res) => {
      try {
        const id = req.params.id;
        const note = req.body.note;

        if (!note) {
          return res.status(400).send({ error: 'Note is required' });
        }

        const foodItem = await client.db('ZeroSpoil').collection('foods-data').findOne({ _id: new ObjectId(id) });

        if (!foodItem) {
          return res.status(404).send({ error: 'Food item not found' });
        }

        // Ensure the logged-in user is the owner
        const userEmail = req.decoded.email;
        if (foodItem.userEmail !== userEmail) {
          return res.status(403).send({ error: 'Unauthorized: You cannot update this item' });
        }

        const query = { _id: new ObjectId(id) };

        const pad = (n) => n.toString().padStart(2, '0');

        const formatDate = (date) => {
          const year = date.getFullYear();
          const month = pad(date.getMonth() + 1);
          const day = pad(date.getDate());

          let hours = date.getHours();
          const minutes = pad(date.getMinutes());
          const ampm = hours >= 12 ? 'pm' : 'am';
          hours = hours % 12 || 12;
          hours = pad(hours);

          return `${year}-${month}-${day} ${hours}:${minutes} ${ampm}`;
        };

        const formattedDate = formatDate(new Date());

        const updateDoc = {
          $set: {
            note: note,
            addedDate: formattedDate,
          },
        };

        const result = await client.db('ZeroSpoil').collection('foods-data').updateOne(query, updateDoc);

        if (result.matchedCount === 0) {
          return res.status(404).send({ error: 'Food item not found' });
        }

        res.send(result);
      } catch (error) {
        console.error('Error updating food data:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Update The Food Data
    app.put('/foods-data/:id', async (req, res) => {
      try {
        const id = req.params.id;
        const food = req.body;

        const query = { _id: new ObjectId(id) };
        const option = { upsert: true };
        const updateDoc = {
          $set: {
            title: food.title,
            quantity: food.quantity,
            expiryDate: food.expiryDate,
          },
        };

        const result = await client.db('ZeroSpoil').collection('foods-data').updateOne(query, updateDoc, option);

        res.send(result);
      } catch (error) {
        console.error('Error updating food data:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Delete The Food Data
    app.delete('/foods-data/:id', verifyFireBaseToken, async (req, res) => {
      try {
        const id = req.params.id;
        const userEmail = req.decoded.email;

        // First, find the food item
        const foodItem = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .findOne({ _id: new ObjectId(id) });

        if (!foodItem) {
          return res.status(404).send({ error: 'Food item not found' });
        }

        // Then, check if the user is authorized to delete the food item
        if (foodItem.userEmail !== userEmail) {
          return res.status(403).send({ error: 'Unauthorized' });
        }

        const query = { _id: new ObjectId(id) };

        const result = await client.db('ZeroSpoil').collection('foods-data').deleteOne(query);

        if (result.deletedCount === 0) {
          return res.status(404).send({ error: 'Food item not found' });
        }

        res.send({ message: 'Food item deleted successfully' });
      } catch (error) {
        console.error('Error deleting food data:', error);
        res.status(500).send({ error: 'Internal server error' });
      }
    });

    // Search Functionality For Food
    app.get('/foods-data/search', async (req, res) => {
      try {
        const { search = "", category = "" } = req.query;

        const query = {};

        if (search) {
          query.title = { $regex: search, $options: "i" };
        }

        if (category) {
          query.category = category;
        }

        const result = await client
          .db('ZeroSpoil')
          .collection('foods-data')
          .find(query)
          .toArray();

        res.send(result);
      } catch (err) {
        res.status(500).send({ message: 'Error fetching filtered foods', error: err.message });
      }
    });

    // Send a ping to confirm a successful connection  
    // await client.db("admin").command({ ping: 1 });
    // console.log("Ping Pong . You successfully connected to MongoDB!");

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
