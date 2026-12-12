const bcrypt = require('bcryptjs');
const password = 'admin123'; // change if you want a different password
bcrypt.hash(password, 10, (err, hash) => {
  console.log(hash);
});